package httpapi

import (
	"reflect"
	"strings"
	"testing"
)

func TestSavedIDsAreBoundedCanonicalAndDeduplicated(t *testing.T) {
	got, err := SavedIDs("7,4,7,9223372036854775807")
	if err != nil || !reflect.DeepEqual(got, []int64{7, 4, 9223372036854775807}) {
		t.Fatalf("SavedIDs = %v, %v", got, err)
	}
	for _, raw := range []string{"", "1,", "01", "+1", "0", "1, 2", "9223372036854775808", strings.Repeat("1,", 20) + "1"} {
		if ids, err := SavedIDs(raw); err == nil {
			t.Errorf("SavedIDs(%q) accepted %v", raw, ids)
		}
	}
}
