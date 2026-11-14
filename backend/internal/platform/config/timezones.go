package config

// Static API and worker images do not carry a system timezone database.
import _ "time/tzdata"
