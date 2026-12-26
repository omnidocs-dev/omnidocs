# Connect a component to Go code

## Choose a small package

In an editable L4 view, right-click the background and choose the Go import action. Paste a complete file with a package clause or drop files from one package together. Use a practice declaration first.

```go
package checkout

type PaymentAdapter struct{}

func (PaymentAdapter) Authorize(amount int) bool {
    return amount >= 100
}
```

## Inspect the preview

Check the receiver, method and signature. Add the repository and package directory when available. Review suggested relationships before saving. The parser reads syntax without executing the file.

## Verify navigation

Right-click the code element to configure a source link. Check branch, file, line range and repository. Open the link using an account allowed to read the repository. A generated preview alone cannot verify remote access. See [repository coverage](#code) to connect an index.
