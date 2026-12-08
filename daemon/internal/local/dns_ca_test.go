package local

import (
	"crypto/x509"
	"encoding/pem"
	"net"
	"os"
	"testing"
)

func query(name string, qtype uint16) []byte {
	q := []byte{0x12, 0x34, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0}
	for _, label := range splitLabels(name) {
		q = append(q, byte(len(label)))
		q = append(q, label...)
	}
	return append(q, 0, byte(qtype>>8), byte(qtype), 0, 1)
}

func splitLabels(s string) []string {
	var out []string
	start := 0
	for i := 0; i <= len(s); i++ {
		if i == len(s) || s[i] == '.' {
			out = append(out, s[start:i])
			start = i + 1
		}
	}
	return out
}

func TestDNS(t *testing.T) {
	a := AnswerDNS(query("shop.test", 1), "test")
	if a[0] != 0x12 || a[3]&0x0f != 0 || a[7] != 1 || !net.IP(a[len(a)-4:]).Equal(net.IPv4(127, 0, 0, 1)) {
		t.Fatalf("A shop.test: % x", a)
	}
	aaaa := AnswerDNS(query("api.shop.test", 28), "test")
	if !net.IP(aaaa[len(aaaa)-16:]).Equal(net.IPv6loopback) {
		t.Fatalf("AAAA: % x", aaaa)
	}
	if nx := AnswerDNS(query("example.com", 1), "test"); nx[3]&0x0f != 3 || nx[7] != 0 {
		t.Fatalf("other zones are NXDOMAIN: % x", nx)
	}
	if AnswerDNS([]byte{1, 2}, "test") != nil {
		t.Fatal("malformed queries are dropped")
	}
	// Over a real socket.
	conn, _ := net.ListenPacket("udp", "127.0.0.1:0")
	defer conn.Close()
	go ServeDNS(conn, "test")
	c, _ := net.Dial("udp", conn.LocalAddr().String())
	c.Write(query("blog.test", 1))
	buf := make([]byte, 512)
	n, _ := c.Read(buf)
	if !net.IP(buf[n-4 : n]).Equal(net.IPv4(127, 0, 0, 1)) {
		t.Fatal("udp answer")
	}
}

func TestCAConstrained(t *testing.T) {
	dir := t.TempDir()
	ca, err := LoadOrCreateCA(dir, "test")
	if err != nil {
		t.Fatal(err)
	}
	if info, _ := os.Stat(dir + "/ca.key"); info.Mode().Perm() != 0o600 {
		t.Fatal("the CA key must be 0600")
	}
	again, err := LoadOrCreateCA(dir, "test")
	if err != nil || !again.Cert.Equal(ca.Cert) {
		t.Fatal("the CA is made once")
	}
	certFile, _, err := ca.SiteCert(dir+"/sites", "shop", []string{"shop.test", "*.shop.test"})
	if err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(certFile)
	b, _ := pem.Decode(data)
	leaf, _ := x509.ParseCertificate(b.Bytes)
	pool := x509.NewCertPool()
	pool.AddCert(ca.Cert)
	if _, err := leaf.Verify(x509.VerifyOptions{DNSName: "api.shop.test", Roots: pool}); err != nil {
		t.Fatalf("a site certificate verifies: %v", err)
	}
	// The name constraints stop the CA from vouching for anything else.
	rogue, _, _ := ca.SiteCert(dir+"/sites", "rogue", []string{"bank.example.com"})
	data, _ = os.ReadFile(rogue)
	b, _ = pem.Decode(data)
	bad, _ := x509.ParseCertificate(b.Bytes)
	if _, err := bad.Verify(x509.VerifyOptions{DNSName: "bank.example.com", Roots: pool}); err == nil {
		t.Fatal("the CA must not be able to vouch for other domains")
	}
}
