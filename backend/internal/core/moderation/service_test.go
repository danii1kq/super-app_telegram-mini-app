package moderation

import "testing"

// The role ladder is the whole authority model, so it is tested directly: a
// mistake here would either lock out a moderator or let a user into a panel.
func TestRoleAtLeast(t *testing.T) {
	cases := []struct {
		role Role
		min  Role
		want bool
	}{
		{RoleUser, RoleUser, true},
		{RoleUser, RoleModerator, false},
		{RoleUser, RoleAdmin, false},
		{RoleModerator, RoleUser, true},
		{RoleModerator, RoleModerator, true},
		{RoleModerator, RoleAdmin, false},
		{RoleAdmin, RoleUser, true},
		{RoleAdmin, RoleModerator, true},
		{RoleAdmin, RoleAdmin, true},
		// An unknown role must never pass a higher bar.
		{Role(""), RoleModerator, false},
		{Role("superuser"), RoleAdmin, false},
	}
	for _, item := range cases {
		if got := item.role.AtLeast(item.min); got != item.want {
			t.Fatalf("%q.AtLeast(%q) = %v, want %v", item.role, item.min, got, item.want)
		}
	}
}
