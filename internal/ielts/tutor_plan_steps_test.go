package ielts

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestTutorSmallSteps(t *testing.T) {
	for _, n := range []int{1, 2, 7, 10, 11} {
		labels := make([]string, n)
		for i := range labels {
			labels[i] = fmt.Sprint("Step ", i+1)
		}
		data, _ := json.Marshal(map[string]any{"steps": labels})
		steps, err := ParseTaskPlan(string(data))
		if (err == nil) != (n >= 2 && n <= 10) || (err == nil && len(steps) != n) {
			t.Fatal(n, err)
		}
	}
	if _, err := ParseTaskPlan(`{"steps":["one"," one "]}`); err == nil {
		t.Fatal("duplicate step")
	}
}
