package main

import (
	"errors"
	"os"
	"os/exec"
)

// findPHP is the PHP that runs Cipi's own PHP (the connectors): $CIPI_PHP,
// else the PHP 8.6 of the local environment, else one on the PATH.
var findPHP = func() (string, error) {
	if p := os.Getenv("CIPI_PHP"); p != "" {
		return p, nil
	}
	if p, err := exec.LookPath("php"); err == nil {
		return p, nil
	}
	return "", errors.New("the connectors run on the PHP of the local environment: install PHP 8.6 under Local")
}
