package cipiapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestRequestAndErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer tok" {
			w.WriteHeader(401)
			json.NewEncoder(w).Encode(map[string]any{"error": "Unauthenticated."})
			return
		}
		switch r.URL.Path {
		case "/api/status":
			json.NewEncoder(w).Encode(map[string]any{"data": map[string]any{"system": map[string]any{"ip": "203.0.113.10"}}})
		case "/api/apps":
			body, _ := io.ReadAll(r.Body)
			if r.Method != "POST" || string(body) != `{"name":"shop"}` {
				t.Errorf("unexpected %s %s", r.Method, body)
			}
			w.WriteHeader(422)
			json.NewEncoder(w).Encode(map[string]any{"message": "The domain is required.", "errors": map[string]any{"domain": []string{"required"}}})
		case "/api/old":
			w.WriteHeader(503)
			json.NewEncoder(w).Encode(map[string]any{"error": "This feature needs Cipi 5.20.0."})
		}
	}))
	defer srv.Close()

	var connected, failed int
	c := &Client{URL: srv.URL, Token: "tok", Timeout: time.Second, OnConnected: func() { connected++ }, OnError: func(string) { failed++ }}

	body, err := c.Request("get", "/status", Options{})
	if err != nil || body.(map[string]any)["data"] == nil {
		t.Fatalf("status: %v %v", body, err)
	}
	_, err = c.Request("post", "/apps", Options{Data: map[string]any{"name": "shop"}})
	e := ToError(err)
	if e.Status != 422 || e.Message != "The domain is required." || e.Details == nil {
		t.Fatalf("422: %+v", e)
	}
	_, err = c.Request("get", "/old", Options{})
	if ToError(err).Status != 503 || failed != 0 {
		t.Fatalf("a 503 'needs Cipi' must not mark the server broken: failed=%d", failed)
	}
	c.Token = "bad"
	_, err = c.Request("get", "/status", Options{})
	if ToError(err).Status != 401 || failed != 1 {
		t.Fatalf("401 must mark the connection: failed=%d err=%v", failed, err)
	}
	if connected != 3 {
		t.Fatalf("connected = %d", connected)
	}
}

func TestUnreachable(t *testing.T) {
	c := &Client{URL: "http://127.0.0.1:1", Token: "x", Timeout: time.Second}
	_, err := c.Request("get", "/status", Options{})
	e := ToError(err)
	if e.Status != 503 || !e.IsConnection() {
		t.Fatalf("want a connection error, got %+v", e)
	}
}

func TestNormalize(t *testing.T) {
	if NormalizeURL(" vps.example.com/ ") != "https://vps.example.com" {
		t.Fatal(NormalizeURL(" vps.example.com/ "))
	}
	if NormalizeToken("Bearer  1|abc ") != "1|abc" {
		t.Fatal("token")
	}
	if q := BuildQuery(map[string]any{"b": true, "a": nil, "n": float64(3)}); q != "?b=1&n=3" {
		t.Fatal(q)
	}
}
