package local

import (
	"bufio"
	"bytes"
	"encoding/base64"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"strings"
	"sync"
	"time"
)

// The mail catcher: an SMTP server on 127.0.0.1 that accepts every message
// and sends none. The inbox is the SMTP user (MAIL_USERNAME, set to the
// site's name in its .env), so each site has its own.

// MailPort is the SMTP port of the catcher (MAIL_PORT).
const MailPort = 2525

// Message is one caught mail.
type Message struct {
	ID          int       `json:"id"`
	Inbox       string    `json:"inbox"`
	From        string    `json:"from"`
	To          []string  `json:"to"`
	Subject     string    `json:"subject"`
	Date        time.Time `json:"date"`
	Text        string    `json:"text,omitempty"`
	HTML        string    `json:"html,omitempty"`
	Size        int       `json:"size"`
	Raw         string    `json:"-"`
	Attachments []string  `json:"attachments,omitempty"`
}

// Mailbox keeps the last messages.
type Mailbox struct {
	mu   sync.Mutex
	seq  int
	msgs []Message
	Max  int
	// OnMessage is told about each new message (an event for the window).
	OnMessage func(Message)
}

// List returns the messages of an inbox ("" = all), newest first, without bodies.
func (b *Mailbox) List(inbox string) []Message {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := []Message{}
	for i := len(b.msgs) - 1; i >= 0; i-- {
		m := b.msgs[i]
		if inbox == "" || m.Inbox == inbox {
			m.Text, m.HTML = "", ""
			out = append(out, m)
		}
	}
	return out
}

// Get returns one message, bodies included.
func (b *Mailbox) Get(id int) (Message, bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, m := range b.msgs {
		if m.ID == id {
			return m, true
		}
	}
	return Message{}, false
}

// Clear empties an inbox ("" = all).
func (b *Mailbox) Clear(inbox string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	kept := b.msgs[:0]
	for _, m := range b.msgs {
		if inbox != "" && m.Inbox != inbox {
			kept = append(kept, m)
		}
	}
	b.msgs = kept
}

func (b *Mailbox) add(inbox, from string, to []string, raw []byte) {
	m := parseMessage(raw)
	b.mu.Lock()
	b.seq++
	m.ID, m.Inbox, m.From, m.To, m.Size, m.Raw = b.seq, inbox, from, to, len(raw), string(raw)
	if m.Date.IsZero() {
		m.Date = time.Now()
	}
	b.msgs = append(b.msgs, m)
	max := b.Max
	if max == 0 {
		max = 500
	}
	if len(b.msgs) > max {
		b.msgs = b.msgs[len(b.msgs)-max:]
	}
	cb := b.OnMessage
	b.mu.Unlock()
	if cb != nil {
		m.Text, m.HTML = "", ""
		cb(m)
	}
}

// ServeSMTP accepts connections until the listener closes.
func (b *Mailbox) ServeSMTP(ln net.Listener) error {
	for {
		c, err := ln.Accept()
		if err != nil {
			return err
		}
		go b.session(c)
	}
}

func (b *Mailbox) session(c net.Conn) {
	defer c.Close()
	r := bufio.NewReader(c)
	w := bufio.NewWriter(c)
	say := func(s string) { w.WriteString(s + "\r\n"); w.Flush() }
	say("220 cipi.test ESMTP Cipi mail catcher — nothing leaves this Mac")
	var from, inbox string
	var to []string
	for {
		_ = c.SetReadDeadline(time.Now().Add(5 * time.Minute))
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		line = strings.TrimRight(line, "\r\n")
		verb := strings.ToUpper(strings.SplitN(line, " ", 2)[0])
		arg := ""
		if i := strings.IndexByte(line, ' '); i > 0 {
			arg = strings.TrimSpace(line[i+1:])
		}
		switch verb {
		case "HELO":
			say("250 cipi.test")
		case "EHLO":
			w.WriteString("250-cipi.test\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250 SIZE 52428800\r\n")
			w.Flush()
		case "AUTH":
			inbox = authUser(arg, r, say)
			say("235 Accepted")
		case "MAIL":
			from, to = addrArg(arg), nil
			say("250 OK")
		case "RCPT":
			to = append(to, addrArg(arg))
			say("250 OK")
		case "DATA":
			say("354 End data with <CR><LF>.<CR><LF>")
			var buf bytes.Buffer
			for {
				l, err := r.ReadString('\n')
				if err != nil {
					return
				}
				if l == ".\r\n" || l == ".\n" {
					break
				}
				buf.WriteString(strings.TrimPrefix(l, "."))
			}
			box := inbox
			if box == "" {
				box = "default"
			}
			b.add(box, from, to, buf.Bytes())
			say("250 OK: caught, not sent")
		case "RSET":
			from, to = "", nil
			say("250 OK")
		case "NOOP":
			say("250 OK")
		case "QUIT":
			say("221 Bye")
			return
		default:
			say("502 Not implemented")
		}
	}
}

func addrArg(arg string) string {
	if i := strings.IndexByte(arg, '<'); i >= 0 {
		if j := strings.IndexByte(arg[i:], '>'); j > 0 {
			return arg[i+1 : i+j]
		}
	}
	return strings.TrimSpace(strings.SplitN(arg, ":", 2)[len(strings.SplitN(arg, ":", 2))-1])
}

// authUser reads AUTH PLAIN or LOGIN and returns the user name; any password is accepted.
func authUser(arg string, r *bufio.Reader, say func(string)) string {
	parts := strings.Fields(arg)
	if len(parts) == 0 {
		return ""
	}
	decode := func(s string) string { d, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(s)); return string(d) }
	switch strings.ToUpper(parts[0]) {
	case "PLAIN":
		payload := ""
		if len(parts) > 1 {
			payload = parts[1]
		} else {
			say("334 ")
			payload, _ = r.ReadString('\n')
		}
		fields := strings.Split(decode(payload), "\x00")
		if len(fields) >= 2 {
			return fields[1]
		}
	case "LOGIN":
		user := ""
		if len(parts) > 1 {
			user = decode(parts[1])
		} else {
			say("334 VXNlcm5hbWU6")
			l, _ := r.ReadString('\n')
			user = decode(l)
		}
		say("334 UGFzc3dvcmQ6")
		_, _ = r.ReadString('\n')
		return user
	}
	return ""
}

func parseMessage(raw []byte) Message {
	var m Message
	msg, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		m.Text = string(raw)
		return m
	}
	dec := new(mime.WordDecoder)
	if s, err := dec.DecodeHeader(msg.Header.Get("Subject")); err == nil {
		m.Subject = s
	}
	if d, err := msg.Header.Date(); err == nil {
		m.Date = d
	}
	readPart(&m, msg.Header.Get("Content-Type"), msg.Header.Get("Content-Transfer-Encoding"), "", msg.Body)
	return m
}

func readPart(m *Message, ctype, encoding, disposition string, body io.Reader) {
	mediaType, params, err := mime.ParseMediaType(ctype)
	if err != nil {
		mediaType = "text/plain"
	}
	if strings.HasPrefix(mediaType, "multipart/") {
		mr := multipart.NewReader(body, params["boundary"])
		for {
			p, err := mr.NextPart()
			if err != nil {
				return
			}
			readPart(m, p.Header.Get("Content-Type"), p.Header.Get("Content-Transfer-Encoding"), p.Header.Get("Content-Disposition"), p)
		}
	}
	switch strings.ToLower(encoding) {
	case "base64":
		body = base64.NewDecoder(base64.StdEncoding, newlineStripper{body})
	case "quoted-printable":
		body = quotedprintable.NewReader(body)
	}
	data, _ := io.ReadAll(io.LimitReader(body, 10<<20))
	if strings.HasPrefix(disposition, "attachment") {
		_, dp, _ := mime.ParseMediaType(disposition)
		m.Attachments = append(m.Attachments, fmt.Sprintf("%s (%d bytes)", dp["filename"], len(data)))
		return
	}
	switch mediaType {
	case "text/html":
		if m.HTML == "" {
			m.HTML = string(data)
		}
	case "text/plain":
		if m.Text == "" {
			m.Text = string(data)
		}
	}
}

type newlineStripper struct{ r io.Reader }

func (n newlineStripper) Read(p []byte) (int, error) {
	buf := make([]byte, len(p))
	k, err := n.r.Read(buf)
	j := 0
	for _, c := range buf[:k] {
		if c != '\r' && c != '\n' {
			p[j] = c
			j++
		}
	}
	return j, err
}
