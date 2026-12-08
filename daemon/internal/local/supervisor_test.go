package local

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSupervisorRestartsAndStops(t *testing.T) {
	sh, err := os.Executable()
	_ = sh
	if _, err = os.Stat("/bin/sh"); err != nil {
		t.Skip("no /bin/sh")
	}
	dir := t.TempDir()
	counter := filepath.Join(dir, "runs")
	s := NewSupervisor()
	p := &Proc{Name: "flaky", Cmd: []string{"/bin/sh", "-c", "echo run >> " + counter + "; sleep 0.2; exit 1"}, Log: filepath.Join(dir, "flaky.log")}
	if err := s.Start(p); err != nil {
		t.Fatal(err)
	}
	time.Sleep(1600 * time.Millisecond)
	data, _ := os.ReadFile(counter)
	if runs := len(data) / 4; runs < 2 {
		t.Fatalf("a dying proc is started again, ran %d times", runs)
	}
	s.Stop("flaky")
	if p.Running() || s.Get("flaky") != nil {
		t.Fatal("stopped and forgotten")
	}

	long := &Proc{Name: "long", Cmd: []string{"/bin/sh", "-c", "sleep 30"}}
	s.Start(long)
	time.Sleep(100 * time.Millisecond)
	if !long.Running() {
		t.Fatal("running")
	}
	start := time.Now()
	s.StopAll()
	if time.Since(start) > 5*time.Second || long.Running() {
		t.Fatal("TERM stops it")
	}
}
