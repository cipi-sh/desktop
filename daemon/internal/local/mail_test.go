package local

import (
	"net"
	"net/smtp"
	"testing"
	"time"
)

func TestMailCatcher(t *testing.T) {
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	defer ln.Close()
	var events int
	box := &Mailbox{OnMessage: func(Message) { events++ }}
	go box.ServeSMTP(ln)

	body := "From: Shop <shop@example.com>\r\nTo: ada@example.com\r\nSubject: =?UTF-8?Q?Ordine_n=C2=B0_42?=\r\nMIME-Version: 1.0\r\n" +
		"Content-Type: multipart/alternative; boundary=b\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nHello Ada\r\n--b\r\nContent-Type: text/html\r\nContent-Transfer-Encoding: base64\r\n\r\nPGgxPkhlbGxvPC9oMT4=\r\n--b--\r\n"
	auth := smtp.PlainAuth("", "shop", "anything", "127.0.0.1")
	// net/smtp refuses PLAIN auth without TLS except to localhost: 127.0.0.1 is fine.
	if err := smtp.SendMail(ln.Addr().String(), auth, "shop@example.com", []string{"ada@example.com"}, []byte(body)); err != nil {
		t.Fatal(err)
	}
	time.Sleep(50 * time.Millisecond)
	list := box.List("shop")
	if len(list) != 1 || list[0].Subject != "Ordine n° 42" || list[0].To[0] != "ada@example.com" || events != 1 {
		t.Fatalf("list: %+v events=%d", list, events)
	}
	m, _ := box.Get(list[0].ID)
	if m.Text != "Hello Ada" || m.HTML != "<h1>Hello</h1>" {
		t.Fatalf("bodies: %q %q", m.Text, m.HTML)
	}
	if len(box.List("blog")) != 0 {
		t.Fatal("inboxes are per site")
	}
	box.Clear("shop")
	if len(box.List("")) != 0 {
		t.Fatal("clear")
	}
}
