"""Send one prompt to an OpenRouter model and write the result to the GitHub job summary (issue #474).

Run by .github/workflows/openrouter-test.yml. Reads OPENROUTER_API_KEY, PROMPT, MODEL and CONTEXT_FILE from the
environment. Uses only the standard library. The key is never printed: only a yes/no for whether it is set.
"""

import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

API = "https://openrouter.ai/api/v1"
FALLBACK = "openrouter/free"
REFERER = "https://github.com/rohansanjeevk/4PL-OS"


def summary(text: str) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    print(text)
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text + "\n")


def request(url: str, key: str | None = None, body: dict | None = None, timeout: int = 120):
    headers = {"Content-Type": "application/json", "HTTP-Referer": REFERER, "X-Title": "4PL OS model check"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if body is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, dict(r.headers), json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        raw = e.read().decode(errors="replace")
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = {"raw": raw[:500]}
        return e.code, dict(e.headers), parsed


def context_text(name: str) -> str:
    name = name.strip()
    if not name:
        return ""
    root = pathlib.Path.cwd().resolve()
    path = (root / name).resolve()
    if root not in path.parents or not path.is_file():
        summary(f"> The context file `{name}` is not a file in this repository, so it was left out.")
        return ""
    return path.read_text(encoding="utf-8", errors="replace")[:4000]


def main() -> int:
    key = os.environ.get("OPENROUTER_API_KEY", "")
    prompt = os.environ.get("PROMPT", "").strip() or "Say hello in one sentence."
    model = os.environ.get("MODEL", "").strip() or FALLBACK
    summary("## OpenRouter free model check\n")
    if not key:
        summary("The repository secret `OPENROUTER_API_KEY` is not set, so nothing was sent.")
        return 1

    # Is the chosen model still listed? The models list is public and needs no key.
    status, _, listed = request(f"{API}/models")
    ids = {m.get("id") for m in listed.get("data", [])} if status == 200 else set()
    free = sorted(i for i in ids if i and i.endswith(":free"))
    if ids and model != FALLBACK and model not in ids:
        summary(f"> `{model}` is not on OpenRouter's model list now, so the run used `{FALLBACK}` instead.")
        model = FALLBACK

    extra = context_text(os.environ.get("CONTEXT_FILE", ""))
    content = f"{prompt}\n\n---\n{extra}" if extra else prompt

    def ask(m: str, max_tokens: int = 2000):
        # Low reasoning effort and room to answer: free reasoning models can spend a small budget on thinking alone.
        body = {
            "model": m,
            "messages": [{"role": "user", "content": content}],
            "max_tokens": max_tokens,
            "reasoning": {"effort": "low"},
        }
        return request(f"{API}/chat/completions", key, body)

    def empty(st: int, rep: dict) -> bool:
        return st == 200 and bool(rep.get("choices")) and not (rep["choices"][0].get("message", {}).get("content") or "").strip()

    started = time.monotonic()
    status, headers, reply = ask(model)
    # Free models share an upstream pool that is often busy (429). Wait as asked and retry twice, then try the router.
    for _ in range(2):
        if status != 429:
            break
        wait = (reply.get("error", {}).get("metadata", {}) or {}).get("retry_after_seconds") or 5
        time.sleep(min(float(wait), 15))
        status, headers, reply = ask(model)
    if status == 429 and model != FALLBACK:
        summary(f"> `{model}` stayed busy upstream, so the run asked `{FALLBACK}` instead.")
        model = FALLBACK
        status, headers, reply = ask(model)
    # A reasoning model can spend the whole budget thinking and return no text (about half the calls in the synthetic
    # test, #477). Ask once more with room to finish; free models cost nothing per token.
    if empty(status, reply):
        summary(f"> `{reply.get('model', model)}` returned no text within 2,000 tokens, so the run asked again with 8,000.")
        status, headers, reply = ask(model, 8000)
    seconds = time.monotonic() - started

    limits = {k: v for k, v in headers.items() if k.lower().startswith("x-ratelimit")}
    summary(f"- **Asked for:** `{model}`")
    summary(f"- **HTTP status:** {status}")
    summary(f"- **Time taken:** {seconds:.1f} s (waits for retries included)")

    ok = status == 200 and reply.get("choices")
    if ok:
        msg = reply["choices"][0].get("message", {})
        text = (msg.get("content") or "").strip()
        usage = reply.get("usage", {})
        summary(f"- **Answered by:** `{reply.get('model', '?')}` via {reply.get('provider', 'unknown provider')}")
        summary(
            f"- **Tokens:** {usage.get('prompt_tokens', '?')} in, {usage.get('completion_tokens', '?')} out"
        )
        summary("\n### Reply\n")
        summary(text or "_The model returned no text (it may have spent its token budget thinking)._")
        ok = bool(text)
    else:
        err = reply.get("error", reply)
        summary("\n### Error\n")
        summary("```\n" + json.dumps(err, indent=2)[:1500] + "\n```")

    summary("\n### Limits\n")
    if limits:
        for k, v in sorted(limits.items()):
            summary(f"- `{k}`: {v}")
    else:
        summary("- The reply carried no rate-limit headers.")
    # The key's own limits. Only these fields: the label can hold part of the key, so it is never printed.
    s, _, info = request(f"{API}/key", key)
    if s == 200:
        d = info.get("data", {})
        # `limit` is a spending cap in dollars on this key; the free models' daily request cap is free_model_daily_requests
        for field in ("is_free_tier", "free_model_daily_requests", "limit", "limit_remaining", "usage", "usage_daily", "rate_limit"):
            if field in d:
                summary(f"- `{field}`: {json.dumps(d[field])}")
    summary(f"- Free models listed right now: {len(free)}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
