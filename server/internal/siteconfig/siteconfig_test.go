package siteconfig

import (
	"strings"
	"testing"
)

func TestEmbeddedConfig(t *testing.T) {
	site := Current()
	codes := site.LocaleCodes()
	if len(codes) < 5 || codes[0] != "zh-CN" {
		t.Fatalf("unexpected locales %v", codes)
	}
	if !site.IsLocalePrefix("ja") || site.IsLocalePrefix("xx") || site.IsLocalePrefix("") {
		t.Fatal("locale prefixes")
	}
	if !strings.HasPrefix(site.AssetVersionURL(), "https://") || !strings.HasPrefix(site.MasterdataVersionURL(), "https://") {
		t.Fatal("upstream URLs")
	}
}

func TestAssetRelease(t *testing.T) {
	hash := strings.Repeat("1", 64)
	root := "https://example.test/moenotes-assets/versions/" + hash + "/versions/" + strings.Repeat("2", 64)
	t.Setenv("PUBLIC_ASSET_API", "https://old.example/")
	t.Setenv("PUBLIC_ASSET_RELEASE_ROOT", "")
	if Current().AssetAPI() != "https://old.example" || HasAssetRelease() {
		t.Fatal("legacy API override ignored")
	}
	t.Setenv("PUBLIC_ASSET_RELEASE_ROOT", root+"/")
	t.Setenv("PUBLIC_GAME_UI_LIBRARY_TW", "game-ui/tw/"+hash+"/manifest.json")
	t.Setenv("PUBLIC_GAME_UI_LIBRARY_JP", root+"/game-ui/jp/"+hash+"/manifest.json")
	if err := ValidateAssetRelease(); err != nil {
		t.Fatal(err)
	}
	if !HasAssetRelease() {
		t.Fatal("release root not detected")
	}
	if Current().AssetVersionURL() != root+"/versions/current_version.json" {
		t.Fatal("release path not preserved")
	}
	t.Setenv("PUBLIC_GAME_UI_LIBRARY_TW", "https://old.example/game-ui/tw/"+hash+"/manifest.json")
	if ValidateAssetRelease() == nil {
		t.Fatal("accepted a manifest from another root")
	}
	t.Setenv("PUBLIC_GAME_UI_LIBRARY_TW", "")
	t.Setenv("PUBLIC_GAME_UI_LIBRARY_JP", "")

	for _, fixed := range []string{
		"https://storage-next.bdon.moe/moenotes-assets/current",
		"https://example.test/moenotes-assets/current/",
		"https://example.test/moenotes-assets/versions/" + strings.Repeat("a", 64),
	} {
		t.Setenv("PUBLIC_ASSET_RELEASE_ROOT", fixed)
		t.Setenv("PUBLIC_GAME_UI_LIBRARY_TW", "game-ui/tw/"+hash+"/manifest.json")
		if err := ValidateAssetRelease(); err != nil {
			t.Fatalf("rejected valid release root %q: %v", fixed, err)
		}
		normalized := strings.TrimRight(fixed, "/")
		if Current().AssetAPI() != normalized {
			t.Errorf("AssetAPI() = %q, want %q", Current().AssetAPI(), normalized)
		}
		if Current().AssetVersionURL() != normalized+"/versions/current_version.json" {
			t.Errorf("AssetVersionURL() = %q", Current().AssetVersionURL())
		}
	}
	t.Setenv("PUBLIC_GAME_UI_LIBRARY_TW", "")

	for _, invalid := range []string{
		"https://example.test", "https://example.test/",
		root + "?a", root + "?", root + "#a", root + "#",
		"https://test@example.test/moenotes-assets/current", "https://user:pass@example.test/moenotes-assets/current",
		"http://example.test/versions/" + hash, "http://example.test/moenotes-assets/current",
		root + "/../versions/" + hash, "https://example.test/moenotes-assets/./current", "https://example.test/moenotes-assets/current/..", "https://example.test/moenotes-assets/current/.",
		"https://example.test/moenotes-assets/current/index.json", "https://example.test/moenotes-assets/current.json",
		"/versions/" + hash, "/moenotes-assets/current", "moenotes-assets/current",
		"https://example.test/po ol/current", `https://example.test\evil/current`,
	} {
		t.Setenv("PUBLIC_ASSET_RELEASE_ROOT", invalid)
		if ValidateAssetRelease() == nil {
			t.Errorf("accepted %s", invalid)
		}
	}
}

func TestAssetPool(t *testing.T) {
	t.Setenv("PUBLIC_ASSET_POOL_CDN", "")
	if HasAssetPool() || ValidateAssetPool() != nil || AssetPoolRoot() != "" {
		t.Fatal("unset pool should be disabled and valid")
	}
	t.Setenv("PUBLIC_ASSET_POOL_CDN", " \t\n ")
	if HasAssetPool() || ValidateAssetPool() != nil || AssetPoolRoot() != "" {
		t.Fatal("whitespace-only pool should be disabled and valid")
	}

	for _, tc := range []struct{ input, root string }{
		{"https://assets.bdon.moe/moenotes-assets/pool", "https://assets.bdon.moe/moenotes-assets/pool"},
		{"  https://assets.bdon.moe/moenotes-assets/pool///  ", "https://assets.bdon.moe/moenotes-assets/pool"},
		{"https://assets.bdon.moe", "https://assets.bdon.moe"},
		{"https://assets.bdon.moe/", "https://assets.bdon.moe"},
		{"https://example.com:443/pool", "https://example.com:443/pool"},
		{"https://[::1]:8443/pool", "https://[::1]:8443/pool"},
	} {
		t.Setenv("PUBLIC_ASSET_POOL_CDN", tc.input)
		if !HasAssetPool() || ValidateAssetPool() != nil {
			t.Errorf("rejected valid pool %q: %v", tc.input, ValidateAssetPool())
		}
		if got := AssetPoolRoot(); got != tc.root {
			t.Errorf("AssetPoolRoot(%q) = %q, want %q", tc.input, got, tc.root)
		}
	}

	for _, invalid := range []string{
		"http://example.com/pool", "ftp://example.com/pool", "/pool", "pool",
		"https://", "https:///pool", "https:////pool", "https://:8443/pool",
		"https://user:pass@example.com/pool", "https://user@example.com/pool", "https://example.com/p@ool",
		"https://example.com/pool?x=1", "https://example.com/pool?", "https://example.com/pool#frag", "https://example.com/pool#",
		`https://example.com\evil/pool`, `https://example.com/pool\sub`,
		"https://example.com/po ol", "https://example.com/po\tol", "https://example.com/\u00a0pool",
		"https://example.com/./pool", "https://example.com/a/./b", "https://example.com/../pool", "https://example.com/a/../b",
		"https://example.com/.", "https://example.com/..",
		"https://example.com:99999/pool", "https://example.com:abc/pool",
	} {
		t.Setenv("PUBLIC_ASSET_POOL_CDN", invalid)
		if !HasAssetPool() {
			t.Errorf("non-empty invalid pool %q not detected", invalid)
		}
		if err := ValidateAssetPool(); err == nil {
			t.Errorf("accepted invalid pool %q", invalid)
		}
	}
}

func TestPlayerPaths(t *testing.T) {
	site := Current()
	cases := map[string]string{
		"/u/tw/21139118822":          "/u/",
		"/u/tw/21139118822/":         "/u/",
		"/ja/u/jp/59336778464/":      "/ja/u/",
		"/zh-tw/u/kr/41139118822":    "/zh-tw/u/",
		"/u/jp/9223372036854775807":  "/u/",
		"/u/jp/9223372036854775808":  "",
		"/u/jp/10000000000000000000": "",
		"/u/jp/0":                    "",
		"/u/tw/31139118822":          "",
		"/u/xx/21139118822":          "",
		"/xx/u/tw/21139118822":       "",
		"/u/tw":                      "",
		"/u/tw/21139118822/extra":    "",
	}
	for path, want := range cases {
		got, ok := site.PlayerShellPath(path)
		if ok != (want != "") || got != want {
			t.Errorf("%s: got %q (%v), want %q", path, got, ok, want)
		}
	}
}

func TestParseRejectsBrokenDocuments(t *testing.T) {
	for _, raw := range []string{
		`{}`,
		`{"locales":[{"code":"a","prefix":"b"}],"player":{"path":"/u"},"upstream":{"assetApi":"x","masterdata":"y"}}`,
		`{"locales":[{"code":"a","prefix":""}],"player":{"path":"u"},"upstream":{"assetApi":"x","masterdata":"y"}}`,
		`{"locales":[{"code":"a","prefix":""}],"player":{"path":"/u","servers":[{"server":"tw","profileId":"("}]},"upstream":{"assetApi":"x","masterdata":"y"}}`,
	} {
		if _, err := Parse([]byte(raw)); err == nil {
			t.Errorf("%s should be refused", raw)
		}
	}
}
