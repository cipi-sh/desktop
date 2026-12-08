package legacy

import (
	"encoding/hex"
	"testing"
)

func TestPBKDF2Vector(t *testing.T) {
	// RFC 6070, PBKDF2-HMAC-SHA1 "password"/"salt", 2 iterations.
	got := hex.EncodeToString(pbkdf2SHA1([]byte("password"), []byte("salt"), 2, 20))
	if got != "ea6c014dc72d6f8ccd1ed92ace1d41f0d8de8957" {
		t.Fatalf("pbkdf2 = %s", got)
	}
}

func TestRoundTrip(t *testing.T) {
	pw := []byte("q8V3bTz4kP1x5Jw7Rf9AhQ==")
	stored := Encrypt("12|abcdefghijklmnopqrstuvwxyz", pw)
	token, err := Decrypt(stored, pw)
	if err != nil || token != "12|abcdefghijklmnopqrstuvwxyz" {
		t.Fatalf("Decrypt = %q, %v", token, err)
	}
	if _, err := Decrypt(stored, []byte("other")); err == nil {
		t.Fatal("a wrong password must not give a token")
	}
	if _, err := Decrypt("not base64!", pw); err != ErrNotLegacy {
		t.Fatalf("want ErrNotLegacy, got %v", err)
	}
}
