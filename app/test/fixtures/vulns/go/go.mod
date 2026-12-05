module example.com/demo

go 1.21

require github.com/gin-gonic/gin v1.7.0

require (
	golang.org/x/text v0.3.0
	github.com/indirect/dep v1.0.0 // indirect
	github.com/replaced/mod v1.0.0
)

replace github.com/replaced/mod => ../mod
