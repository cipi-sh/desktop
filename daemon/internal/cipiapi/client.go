// Package cipiapi is the Cipi REST API client of Cipi Desktop: a port of
// cipi/gui's CipiApiClient (and of the Electron app's cipi-api.js), with the
// same messages and statuses, so the interface shows what the panel shows.
//
// It lives in cipid only: API tokens never reach the interface.
package cipiapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
)

const userAgent = "cipi-desktop"

// Error is what the interface receives: the message cipi/gui would show,
// the HTTP status, and validation errors or {"connection": "..."} when the
// server was not reached.
type Error struct {
	Message string `json:"message"`
	Status  int    `json:"status"`
	Details any    `json:"details"`
}

func (e *Error) Error() string { return e.Message }

// IsConnection says the server was not reached at all.
func (e *Error) IsConnection() bool {
	d, ok := e.Details.(map[string]any)
	return ok && d["connection"] != nil
}

// ToError turns any error into the shape the interface expects.
func ToError(err error) *Error {
	var e *Error
	if errors.As(err, &e) {
		return e
	}
	if err == nil {
		return nil
	}
	return &Error{Message: err.Error(), Status: 500}
}

func fromResponse(status int, body any) *Error {
	b, _ := body.(map[string]any)
	message := fmt.Sprintf("API request failed with status %d", status)
	if b != nil {
		if s := stringOf(b["error"]); s != "" {
			message = s
		} else if s := stringOf(b["message"]); s != "" {
			message = s
		}
	}
	var details any
	if b != nil {
		if errs, ok := b["errors"].(map[string]any); ok {
			details = errs
		}
	}
	return &Error{Message: message, Status: status, Details: details}
}

func stringOf(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case nil:
		return ""
	default:
		return fmt.Sprint(t)
	}
}

var schemeRe = regexp.MustCompile(`(?i)^https?://`)

// NormalizeURL adds https:// and removes trailing slashes, like the panel.
func NormalizeURL(u string) string {
	u = strings.TrimSpace(u)
	if u != "" && !schemeRe.MatchString(u) {
		u = "https://" + u
	}
	return strings.TrimRight(u, "/")
}

var bearerRe = regexp.MustCompile(`(?i)^bearer\s+`)

// NormalizeToken accepts a token pasted as "Bearer abc…".
func NormalizeToken(t string) string {
	return strings.TrimSpace(bearerRe.ReplaceAllString(strings.TrimSpace(t), ""))
}

// BuildQuery encodes a query the way the Electron app did: nulls dropped,
// booleans as 1/0, keys in a stable order.
func BuildQuery(query map[string]any) string {
	if len(query) == 0 {
		return ""
	}
	keys := make([]string, 0, len(query))
	for k := range query {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	values := url.Values{}
	for _, k := range keys {
		switch v := query[k].(type) {
		case nil:
			continue
		case bool:
			if v {
				values.Add(k, "1")
			} else {
				values.Add(k, "0")
			}
		case float64:
			values.Add(k, strings.TrimSuffix(strings.TrimRight(fmt.Sprintf("%f", v), "0"), "."))
		default:
			values.Add(k, fmt.Sprint(v))
		}
	}
	s := values.Encode()
	if s == "" {
		return ""
	}
	return "?" + s
}

// Client calls one server.
type Client struct {
	URL     string
	Token   string
	Timeout time.Duration
	HTTP    *http.Client
	// OnConnected is called after an answer that proves the server reachable.
	OnConnected func()
	// OnError is called when the connection looks broken: unreachable,
	// refused token, server error.
	OnError func(message string)
}

// Options of one request.
type Options struct {
	Query   map[string]any
	Data    map[string]any
	Raw     *string
	Timeout time.Duration
}

func (c *Client) apiURL() string { return NormalizeURL(c.URL) + "/api" }

func (c *Client) httpClient() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return http.DefaultClient
}

func (c *Client) connected() {
	if c.OnConnected != nil {
		c.OnConnected()
	}
}

func (c *Client) failed(msg string) {
	if c.OnError != nil {
		c.OnError(msg)
	}
}

// Request calls method (get, post, put, delete, putRaw) on path, relative to
// {url}/api, and returns the decoded JSON body.
func (c *Client) Request(method, path string, opts Options) (any, error) {
	m := strings.ToLower(method)
	if m == "" {
		m = "get"
	}
	target := c.apiURL() + path + BuildQuery(opts.Query)
	headers := http.Header{}
	headers.Set("Authorization", "Bearer "+c.Token)
	headers.Set("Accept", "application/json")
	headers.Set("User-Agent", userAgent)

	httpMethod := strings.ToUpper(m)
	var body io.Reader
	switch {
	case m == "putraw":
		httpMethod = "PUT"
		headers.Set("Content-Type", "application/json")
		raw := ""
		if opts.Raw != nil {
			raw = *opts.Raw
		}
		body = strings.NewReader(raw)
	case (m == "post" || m == "put" || m == "delete") && len(opts.Data) > 0:
		data, err := json.Marshal(opts.Data)
		if err != nil {
			return nil, err
		}
		headers.Set("Content-Type", "application/json")
		body = bytes.NewReader(data)
	case m == "post" || m == "put":
		headers.Set("Content-Type", "application/json")
		body = strings.NewReader("{}")
	}

	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = c.Timeout
	}
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, httpMethod, target, body)
	if err != nil {
		return nil, &Error{Message: "Unable to connect to server. Check the URL and network.", Status: 503, Details: map[string]any{"connection": err.Error()}}
	}
	req.Header = headers

	resp, err := c.httpClient().Do(req)
	if err != nil {
		reason := err.Error()
		if errors.Is(err, context.DeadlineExceeded) {
			reason = fmt.Sprintf("timed out after %ds", int(timeout.Seconds()))
		}
		c.failed("Connection failed: " + reason)
		return nil, &Error{Message: "Unable to connect to server. Check the URL and network.", Status: 503, Details: map[string]any{"connection": reason}}
	}
	return c.handle(resp)
}

func (c *Client) handle(resp *http.Response) (any, error) {
	defer resp.Body.Close()
	text, _ := io.ReadAll(resp.Body)
	var decoded any
	if len(text) > 0 {
		if json.Unmarshal(text, &decoded) != nil {
			decoded = nil
		}
	}

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		c.connected()
		if decoded == nil {
			return map[string]any{}, nil
		}
		return decoded, nil
	}

	status := resp.StatusCode
	errorText := ""
	if m, ok := decoded.(map[string]any); ok {
		errorText = stringOf(m["error"])
	}
	// 4xx answers such as 404/409/422 prove the server is reachable; only
	// auth failures and server errors flag the connection as broken — and a
	// 503 that only says the server's Cipi is older than a feature needs
	// does not.
	needsNewerCipi := status == 503 && strings.Contains(errorText, " needs Cipi ")
	if status == 401 || (status == 403 && strings.Contains(errorText, "IP not allowed")) || (status >= 500 && !needsNewerCipi) {
		msg := fmt.Sprintf("HTTP %d", status)
		if m, ok := decoded.(map[string]any); ok {
			if s := stringOf(m["error"]); s != "" {
				msg = s
			} else if s := stringOf(m["message"]); s != "" {
				msg = s
			}
		}
		c.failed(msg)
	} else {
		c.connected()
	}
	return nil, fromResponse(status, decoded)
}

// SendChunk uploads one chunk of a database dump (multipart).
func (c *Client) SendChunk(uploadID string, index int, chunk []byte) (any, error) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	_ = w.WriteField("index", fmt.Sprint(index))
	part, err := w.CreateFormFile("chunk", "chunk.bin")
	if err != nil {
		return nil, err
	}
	if _, err := part.Write(chunk); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}

	timeout := c.Timeout
	if timeout < 2*time.Minute {
		timeout = 2 * time.Minute
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", c.apiURL()+"/dbs/uploads/"+url.PathEscape(uploadID)+"/chunks", &buf)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return nil, &Error{Message: "Unable to connect to server. Check the URL and network.", Status: 503, Details: map[string]any{"connection": err.Error()}}
	}
	return c.handle(resp)
}
