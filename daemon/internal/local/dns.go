package local

import (
	"encoding/binary"
	"errors"
	"net"
	"strings"
)

// The resolver of the TLD (.test): every name under it is this Mac,
// 127.0.0.1 and ::1. macOS sends it the questions through
// /etc/resolver/test ("nameserver 127.0.0.1", "port 53535").

// DNSPort is where cipid answers.
const DNSPort = 53535

// ServeDNS answers on UDP until the connection closes.
func ServeDNS(conn net.PacketConn, tld string) error {
	buf := make([]byte, 1500)
	for {
		n, addr, err := conn.ReadFrom(buf)
		if err != nil {
			if errors.Is(err, net.ErrClosed) {
				return nil
			}
			return err
		}
		if answer := AnswerDNS(buf[:n], tld); answer != nil {
			_, _ = conn.WriteTo(answer, addr)
		}
	}
}

// AnswerDNS builds the answer to one query, or nil for a malformed one.
func AnswerDNS(q []byte, tld string) []byte {
	if len(q) < 12 || binary.BigEndian.Uint16(q[4:6]) != 1 {
		return nil
	}
	name, end, ok := readName(q, 12)
	if !ok || end+4 > len(q) {
		return nil
	}
	qtype := binary.BigEndian.Uint16(q[end : end+2])
	question := q[12 : end+4]
	name = strings.ToLower(strings.TrimSuffix(name, "."))
	ours := name == tld || strings.HasSuffix(name, "."+tld)

	out := make([]byte, 12, 128)
	copy(out[0:2], q[0:2])          // id
	flags := uint16(0x8180)         // response, recursion desired+available, no error
	flags |= uint16(q[2]&0x01) << 8 // keep RD as asked
	if !ours {
		flags = (flags &^ 0x000f) | 3 // NXDOMAIN: not our zone
	}
	binary.BigEndian.PutUint16(out[2:4], flags)
	binary.BigEndian.PutUint16(out[4:6], 1) // one question
	out = append(out, question...)

	var answers [][]byte
	if ours {
		switch qtype {
		case 1: // A
			answers = append(answers, record(1, net.IPv4(127, 0, 0, 1).To4()))
		case 28: // AAAA
			answers = append(answers, record(28, net.IPv6loopback))
		case 255: // ANY
			answers = append(answers, record(1, net.IPv4(127, 0, 0, 1).To4()), record(28, net.IPv6loopback))
		}
	}
	binary.BigEndian.PutUint16(out[6:8], uint16(len(answers)))
	for _, a := range answers {
		out = append(out, a...)
	}
	return out
}

func record(rtype uint16, ip []byte) []byte {
	r := []byte{0xc0, 0x0c} // the name of the question
	r = binary.BigEndian.AppendUint16(r, rtype)
	r = binary.BigEndian.AppendUint16(r, 1)  // IN
	r = binary.BigEndian.AppendUint32(r, 60) // TTL
	r = binary.BigEndian.AppendUint16(r, uint16(len(ip)))
	return append(r, ip...)
}

func readName(b []byte, off int) (string, int, bool) {
	var labels []string
	for off < len(b) {
		l := int(b[off])
		if l == 0 {
			return strings.Join(labels, "."), off + 1, true
		}
		if l&0xc0 != 0 || off+1+l > len(b) {
			return "", 0, false
		}
		labels = append(labels, string(b[off+1:off+1+l]))
		off += 1 + l
	}
	return "", 0, false
}
