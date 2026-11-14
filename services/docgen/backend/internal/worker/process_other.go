//go:build !linux

package worker

import (
	"os/exec"
	"time"
)

func configureAgentProcess(cmd *exec.Cmd) { cmd.WaitDelay = 3 * time.Second }
func stopAgentChildren(cmd *exec.Cmd)     {}
