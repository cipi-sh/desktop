package local

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"time"
)

// The supervisor of the environment: nginx, the PHP-FPM of each version, the
// databases and the workers of the sites, each restarted when it dies (with
// a growing pause), each logging to its own file.

// Proc is one supervised program.
type Proc struct {
	Name string
	Cmd  []string
	Dir  string
	Env  []string
	Log  string

	mu       sync.Mutex
	cmd      *exec.Cmd
	stopping bool
	running  bool
	started  time.Time
	lastErr  string
	restarts int
	done     chan struct{}
}

// Supervisor runs procs by name.
type Supervisor struct {
	mu    sync.Mutex
	procs map[string]*Proc
	// OnChange is told when a proc starts or stops.
	OnChange func(name string, running bool)
}

// NewSupervisor returns an empty one.
func NewSupervisor() *Supervisor { return &Supervisor{procs: map[string]*Proc{}} }

// Start runs p (replacing a stopped proc of the same name); a running one is left alone.
func (s *Supervisor) Start(p *Proc) error {
	s.mu.Lock()
	if old, ok := s.procs[p.Name]; ok && old.Running() {
		s.mu.Unlock()
		return nil
	}
	s.procs[p.Name] = p
	s.mu.Unlock()
	if len(p.Cmd) == 0 {
		return errors.New("nothing to run")
	}
	if _, err := os.Stat(p.Cmd[0]); err != nil {
		return err
	}
	p.done = make(chan struct{})
	go s.loop(p)
	return nil
}

func (s *Supervisor) loop(p *Proc) {
	defer close(p.done)
	backoff := time.Second
	for {
		p.mu.Lock()
		if p.stopping {
			p.mu.Unlock()
			return
		}
		cmd := exec.Command(p.Cmd[0], p.Cmd[1:]...)
		cmd.Dir, cmd.Env = p.Dir, append(os.Environ(), p.Env...)
		cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
		if p.Log != "" {
			_ = os.MkdirAll(filepath.Dir(p.Log), 0o700)
			if f, err := os.OpenFile(p.Log, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
				cmd.Stdout, cmd.Stderr = f, f
				defer f.Close()
			}
		}
		err := cmd.Start()
		if err != nil {
			p.lastErr, p.running = err.Error(), false
			p.mu.Unlock()
			return
		}
		p.cmd, p.running, p.started = cmd, true, time.Now()
		p.mu.Unlock()
		if s.OnChange != nil {
			s.OnChange(p.Name, true)
		}

		err = cmd.Wait()

		p.mu.Lock()
		p.running = false
		if err != nil {
			p.lastErr = err.Error()
		}
		stopping := p.stopping
		if time.Since(p.started) > time.Minute {
			backoff = time.Second
		}
		p.restarts++
		p.mu.Unlock()
		if s.OnChange != nil {
			s.OnChange(p.Name, false)
		}
		if stopping {
			return
		}
		time.Sleep(backoff)
		if backoff < 30*time.Second {
			backoff *= 2
		}
	}
}

// Running says whether it runs now.
func (p *Proc) Running() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.running
}

// LastError is why it last stopped.
func (p *Proc) LastError() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.lastErr
}

// Stop ends a proc (TERM, then KILL after 10 s) and forgets it.
func (s *Supervisor) Stop(name string) {
	s.mu.Lock()
	p := s.procs[name]
	delete(s.procs, name)
	s.mu.Unlock()
	if p == nil {
		return
	}
	p.mu.Lock()
	p.stopping = true
	cmd := p.cmd
	p.mu.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGTERM)
		select {
		case <-p.done:
		case <-time.After(10 * time.Second):
			_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			<-p.done
		}
	}
}

// Signal sends a signal (nginx reload: HUP) to a running proc.
func (s *Supervisor) Signal(name string, sig syscall.Signal) {
	s.mu.Lock()
	p := s.procs[name]
	s.mu.Unlock()
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.cmd != nil && p.cmd.Process != nil && p.running {
		_ = p.cmd.Process.Signal(sig)
	}
}

// Get returns a proc.
func (s *Supervisor) Get(name string) *Proc {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.procs[name]
}

// Names lists the procs.
func (s *Supervisor) Names() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []string
	for n := range s.procs {
		out = append(out, n)
	}
	return out
}

// StopAll ends everything.
func (s *Supervisor) StopAll() {
	for _, n := range s.Names() {
		s.Stop(n)
	}
}
