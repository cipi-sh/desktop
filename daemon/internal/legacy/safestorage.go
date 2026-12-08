// Package legacy reads what the Electron version of Cipi Desktop left
// behind: API tokens encrypted with Electron's safeStorage. On macOS that
// is Chromium's OSCrypt: a password kept in the Keychain ("Cipi Safe
// Storage"), a key derived from it with PBKDF2-HMAC-SHA1 ("saltysalt", 1003
// rounds, 16 bytes), AES-128-CBC with an IV of 16 spaces, and a "v10"
// prefix. cipid decrypts each token once and moves it to the Keychain item
// cipi-cli shares; reading the password makes macOS ask the user once.
package legacy

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"errors"
)

// ErrNotLegacy is a value that is not an Electron safeStorage ciphertext.
var ErrNotLegacy = errors.New("not a safeStorage value")

// Decrypt turns a stored value (base64 of the ciphertext) back into the
// token, with the Keychain password of the Electron app.
func Decrypt(stored string, password []byte) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(stored)
	if err != nil || len(raw) < 3+aes.BlockSize || !bytes.HasPrefix(raw, []byte("v10")) {
		return "", ErrNotLegacy
	}
	data := raw[3:]
	if len(data)%aes.BlockSize != 0 {
		return "", ErrNotLegacy
	}
	key := pbkdf2SHA1(password, []byte("saltysalt"), 1003, 16)
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	iv := bytes.Repeat([]byte{' '}, aes.BlockSize)
	out := make([]byte, len(data))
	cipher.NewCBCDecrypter(block, iv).CryptBlocks(out, data)
	return unpad(out)
}

// Encrypt is the reverse, for tests.
func Encrypt(token string, password []byte) string {
	key := pbkdf2SHA1(password, []byte("saltysalt"), 1003, 16)
	block, _ := aes.NewCipher(key)
	pad := aes.BlockSize - len(token)%aes.BlockSize
	plain := append([]byte(token), bytes.Repeat([]byte{byte(pad)}, pad)...)
	out := make([]byte, len(plain))
	cipher.NewCBCEncrypter(block, bytes.Repeat([]byte{' '}, aes.BlockSize)).CryptBlocks(out, plain)
	return base64.StdEncoding.EncodeToString(append([]byte("v10"), out...))
}

func unpad(b []byte) (string, error) {
	if len(b) == 0 {
		return "", ErrNotLegacy
	}
	n := int(b[len(b)-1])
	if n == 0 || n > aes.BlockSize || n > len(b) {
		return "", errors.New("wrong key for this token")
	}
	for _, c := range b[len(b)-n:] {
		if int(c) != n {
			return "", errors.New("wrong key for this token")
		}
	}
	return string(b[:len(b)-n]), nil
}

// pbkdf2SHA1 is RFC 8018 PBKDF2 with HMAC-SHA1 (crypto/pbkdf2 needs Go 1.24).
func pbkdf2SHA1(password, salt []byte, iter, keyLen int) []byte {
	prf := hmac.New(sha1.New, password)
	hashLen := prf.Size()
	blocks := (keyLen + hashLen - 1) / hashLen
	out := make([]byte, 0, blocks*hashLen)
	buf := make([]byte, 4)
	for i := 1; i <= blocks; i++ {
		prf.Reset()
		prf.Write(salt)
		binary.BigEndian.PutUint32(buf, uint32(i))
		prf.Write(buf)
		u := prf.Sum(nil)
		t := append([]byte(nil), u...)
		for n := 1; n < iter; n++ {
			prf.Reset()
			prf.Write(u)
			u = prf.Sum(u[:0])
			for x := range t {
				t[x] ^= u[x]
			}
		}
		out = append(out, t...)
	}
	return out[:keyLen]
}
