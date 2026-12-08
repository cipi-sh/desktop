package local

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// The part of YAML a cipi.yml uses — block maps and lists by indentation,
// inline [lists] and {maps}, quoted and plain scalars, comments — read
// without a dependency. Anything else (anchors, multi-line strings) is
// out of scope: cipi.yml never needs it.

type yLine struct {
	indent int
	text   string
	no     int
}

// ParseYAML reads a document into maps, lists and scalars.
func ParseYAML(data string) (any, error) {
	var lines []yLine
	for i, raw := range strings.Split(strings.ReplaceAll(data, "\r\n", "\n"), "\n") {
		text := stripComment(raw)
		if strings.TrimSpace(text) == "" || strings.TrimSpace(text) == "---" {
			continue
		}
		indent := len(text) - len(strings.TrimLeft(text, " "))
		lines = append(lines, yLine{indent: indent, text: strings.TrimSpace(text), no: i + 1})
	}
	if len(lines) == 0 {
		return map[string]any{}, nil
	}
	p := &yParser{lines: lines}
	v, err := p.block(lines[0].indent)
	if err != nil {
		return nil, err
	}
	if p.pos < len(lines) {
		return nil, fmt.Errorf("line %d: unexpected indentation", lines[p.pos].no)
	}
	return v, nil
}

func stripComment(s string) string {
	inS, inD := false, false
	for i, c := range s {
		switch c {
		case '\'':
			if !inD {
				inS = !inS
			}
		case '"':
			if !inS {
				inD = !inD
			}
		case '#':
			if !inS && !inD && (i == 0 || s[i-1] == ' ' || s[i-1] == '\t') {
				return s[:i]
			}
		}
	}
	return s
}

type yParser struct {
	lines []yLine
	pos   int
}

func (p *yParser) block(indent int) (any, error) {
	if p.pos >= len(p.lines) {
		return nil, nil
	}
	if strings.HasPrefix(p.lines[p.pos].text, "- ") || p.lines[p.pos].text == "-" {
		return p.list(indent)
	}
	return p.mapping(indent)
}

func (p *yParser) mapping(indent int) (map[string]any, error) {
	out := map[string]any{}
	for p.pos < len(p.lines) {
		l := p.lines[p.pos]
		if l.indent < indent {
			break
		}
		if l.indent > indent {
			return nil, fmt.Errorf("line %d: unexpected indentation", l.no)
		}
		key, rest, ok := splitKey(l.text)
		if !ok {
			return nil, fmt.Errorf("line %d: expected key: value", l.no)
		}
		p.pos++
		if rest == "" {
			if p.pos < len(p.lines) && p.lines[p.pos].indent > indent {
				v, err := p.block(p.lines[p.pos].indent)
				if err != nil {
					return nil, err
				}
				out[key] = v
			} else if p.pos < len(p.lines) && p.lines[p.pos].indent == indent && strings.HasPrefix(p.lines[p.pos].text, "- ") {
				// A list at the same indentation as its key.
				v, err := p.list(indent)
				if err != nil {
					return nil, err
				}
				out[key] = v
			} else {
				out[key] = nil
			}
			continue
		}
		v, err := inline(rest)
		if err != nil {
			return nil, fmt.Errorf("line %d: %w", l.no, err)
		}
		out[key] = v
	}
	return out, nil
}

func (p *yParser) list(indent int) ([]any, error) {
	var out []any
	for p.pos < len(p.lines) {
		l := p.lines[p.pos]
		if l.indent != indent || !(strings.HasPrefix(l.text, "- ") || l.text == "-") {
			break
		}
		item := strings.TrimSpace(strings.TrimPrefix(l.text, "-"))
		if item == "" {
			p.pos++
			if p.pos < len(p.lines) && p.lines[p.pos].indent > indent {
				v, err := p.block(p.lines[p.pos].indent)
				if err != nil {
					return nil, err
				}
				out = append(out, v)
			} else {
				out = append(out, nil)
			}
			continue
		}
		if _, _, isMap := splitKey(item); isMap && !strings.HasPrefix(item, "{") && !strings.HasPrefix(item, "\"") && !strings.HasPrefix(item, "'") {
			// "- key: value" starts a map whose other keys are indented under it.
			itemIndent := indent + (len(l.text) - len(item))
			p.lines[p.pos] = yLine{indent: itemIndent, text: item, no: l.no}
			m, err := p.mapping(itemIndent)
			if err != nil {
				return nil, err
			}
			out = append(out, m)
			continue
		}
		v, err := inline(item)
		if err != nil {
			return nil, fmt.Errorf("line %d: %w", l.no, err)
		}
		out = append(out, v)
		p.pos++
	}
	return out, nil
}

// splitKey splits "key: rest" (a quoted key included).
func splitKey(s string) (string, string, bool) {
	if strings.HasPrefix(s, "\"") || strings.HasPrefix(s, "'") {
		q := s[0]
		end := strings.IndexByte(s[1:], q)
		if end < 0 {
			return "", "", false
		}
		key := s[1 : end+1]
		rest := strings.TrimSpace(s[end+2:])
		if !strings.HasPrefix(rest, ":") {
			return "", "", false
		}
		return key, strings.TrimSpace(rest[1:]), true
	}
	i := strings.Index(s, ": ")
	if i < 0 {
		if strings.HasSuffix(s, ":") {
			return strings.TrimSpace(s[:len(s)-1]), "", true
		}
		return "", "", false
	}
	if strings.ContainsAny(s[:i], "[{") {
		return "", "", false
	}
	return strings.TrimSpace(s[:i]), strings.TrimSpace(s[i+2:]), true
}

// inline reads a scalar, a [list] or a {map} written on one line.
func inline(s string) (any, error) {
	r := &inlineReader{s: strings.TrimSpace(s)}
	v, err := r.value()
	if err != nil {
		return nil, err
	}
	r.space()
	if r.i < len(r.s) {
		// A plain scalar with spaces or colons in it ("a b", "http://x").
		return scalar(strings.TrimSpace(s)), nil
	}
	return v, nil
}

type inlineReader struct {
	s string
	i int
}

func (r *inlineReader) space() {
	for r.i < len(r.s) && (r.s[r.i] == ' ' || r.s[r.i] == '\t') {
		r.i++
	}
}

func (r *inlineReader) value() (any, error) {
	r.space()
	if r.i >= len(r.s) {
		return nil, nil
	}
	switch r.s[r.i] {
	case '[':
		r.i++
		var out []any
		for {
			r.space()
			if r.i < len(r.s) && r.s[r.i] == ']' {
				r.i++
				return out, nil
			}
			v, err := r.value()
			if err != nil {
				return nil, err
			}
			out = append(out, v)
			r.space()
			if r.i < len(r.s) && r.s[r.i] == ',' {
				r.i++
				continue
			}
			if r.i < len(r.s) && r.s[r.i] == ']' {
				r.i++
				return out, nil
			}
			return nil, fmt.Errorf("unterminated list")
		}
	case '{':
		r.i++
		out := map[string]any{}
		for {
			r.space()
			if r.i < len(r.s) && r.s[r.i] == '}' {
				r.i++
				return out, nil
			}
			key := r.token(":")
			if r.i >= len(r.s) || r.s[r.i] != ':' {
				return nil, fmt.Errorf("expected ':' in an inline map")
			}
			r.i++
			v, err := r.value()
			if err != nil {
				return nil, err
			}
			out[strings.Trim(strings.TrimSpace(key), `"'`)] = v
			r.space()
			if r.i < len(r.s) && r.s[r.i] == ',' {
				r.i++
				continue
			}
			if r.i < len(r.s) && r.s[r.i] == '}' {
				r.i++
				return out, nil
			}
			return nil, fmt.Errorf("unterminated map")
		}
	case '"', '\'':
		q := r.s[r.i]
		r.i++
		start := r.i
		for r.i < len(r.s) && r.s[r.i] != q {
			if q == '"' && r.s[r.i] == '\\' {
				r.i++
			}
			r.i++
		}
		if r.i >= len(r.s) {
			return nil, fmt.Errorf("unterminated string")
		}
		text := r.s[start:r.i]
		r.i++
		if q == '"' {
			if u, err := strconv.Unquote(`"` + text + `"`); err == nil {
				text = u
			}
		}
		return text, nil
	}
	return scalar(strings.TrimSpace(r.token(",]}"))), nil
}

func (r *inlineReader) token(stops string) string {
	start := r.i
	for r.i < len(r.s) && !strings.ContainsRune(stops, rune(r.s[r.i])) {
		r.i++
	}
	return r.s[start:r.i]
}

func scalar(s string) any {
	switch strings.ToLower(s) {
	case "true", "yes", "on":
		return true
	case "false", "no", "off":
		return false
	case "null", "~", "":
		return nil
	}
	if n, err := strconv.ParseInt(s, 10, 64); err == nil {
		return n
	}
	// Anything else — 8.6 included — stays a string: versions are compared as text.
	return s
}

// CipiYml is what the local environment takes from a project's cipi.yml.
type CipiYml struct {
	Found    bool              `json:"found"`
	File     string            `json:"file,omitempty"`
	Error    string            `json:"error,omitempty"`
	PHP      string            `json:"php,omitempty"`
	Aliases  []string          `json:"aliases,omitempty"`
	Ini      map[string]string `json:"ini,omitempty"`
	Horizon  bool              `json:"horizon,omitempty"`
	Reverb   bool              `json:"reverb,omitempty"`
	Schedule bool              `json:"schedule,omitempty"`
	Search   bool              `json:"search,omitempty"`
	Health   string            `json:"health,omitempty"`
	Required []string          `json:"env_required,omitempty"`
	Build    string            `json:"node_build,omitempty"`
	Branch   string            `json:"branch,omitempty"`
	// Databases are the extra databases the server creates.
	Databases []string `json:"databases,omitempty"`
}

// ReadCipiYml reads cipi.yml (or cipi-<env>.yml) in a project.
func ReadCipiYml(dir, env string) CipiYml {
	names := []string{"cipi.yml"}
	if env != "" && env != "production" {
		names = append([]string{"cipi-" + env + ".yml"}, names...)
	}
	for _, name := range names {
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			continue
		}
		y := CipiYml{Found: true, File: name}
		doc, err := ParseYAML(string(data))
		if err != nil {
			y.Error = err.Error()
			return y
		}
		root, _ := doc.(map[string]any)
		app, _ := root["app"].(map[string]any)
		y.PHP = str(app["php"])
		y.Aliases = strList(app["aliases"])
		if ini, ok := app["ini"].(map[string]any); ok {
			y.Ini = map[string]string{}
			for k, v := range ini {
				y.Ini[k] = str(v)
			}
		}
		workers, _ := root["workers"].(map[string]any)
		y.Horizon, y.Reverb = truthy(workers["horizon"]), truthy(workers["reverb"])
		y.Schedule, y.Search = truthy(root["schedule"]), truthy(root["search"])
		if h, ok := root["health"].(map[string]any); ok {
			y.Health = str(h["url"])
		}
		if e, ok := root["env"].(map[string]any); ok {
			y.Required = strList(e["required"])
		}
		if d, ok := root["deploy"].(map[string]any); ok {
			y.Build, y.Branch = str(d["node_build"]), str(d["branch"])
		}
		if dbs, ok := root["databases"].([]any); ok {
			for _, db := range dbs {
				switch v := db.(type) {
				case string:
					y.Databases = append(y.Databases, v)
				case map[string]any:
					if n := str(v["name"]); n != "" {
						y.Databases = append(y.Databases, n)
					}
				}
			}
		}
		return y
	}
	return CipiYml{}
}

func str(v any) string {
	switch t := v.(type) {
	case nil:
		return ""
	case string:
		return t
	default:
		return fmt.Sprint(t)
	}
}

func strList(v any) []string {
	var out []string
	if l, ok := v.([]any); ok {
		for _, x := range l {
			if s := str(x); s != "" {
				out = append(out, s)
			}
		}
	}
	return out
}

func truthy(v any) bool {
	switch t := v.(type) {
	case bool:
		return t
	case map[string]any:
		return len(t) > 0
	case string:
		return t != "" && t != "false"
	}
	return v != nil
}
