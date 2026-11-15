package media

import "testing"

func BenchmarkNormalizeMirroredPhone(b *testing.B) {
	raw := withOrientation(b, makeJPEG(b, 4000, 3000), 7)
	b.ReportAllocs()
	b.SetBytes(int64(len(raw)))
	b.ResetTimer()
	for b.Loop() {
		result, err := Normalize(raw)
		if err != nil || result.Width != 1500 || result.Height != 2000 {
			b.Fatalf("normalization: %dx%d %v", result.Width, result.Height, err)
		}
	}
}
