# FormFlow — Production Incident Report

> **Completion Timing:** Complete this report after live deployment is verified working and the controlled failure / incident has been diagnosed and resolved.  
> **Rule:** Include concrete evidence (exact command output, HTTP responses, container logs, and screenshots in `screenshots/`). Avoid vague descriptions like *"the app stopped working."*

---

## Incident Metadata
- **Date & Time (UTC):** `YYYY-MM-DD HH:MM UTC`
- **Affected Release Tag:** `v1.0.<RUN>-<SHA>`
- **Restored / Fixed Release Tag:** `v1.0.<RUN>-<SHA>`
- **Investigators:** Group 1 (`@JzwylFSE` & Sub-Groups 2 & 3)

---

## 1. Symptom
*Describe exactly what happened and how you observed it (command output, HTTP status code, container logs, and error screenshot).*

```text
# Paste exact curl / HTTP response / log snippet here
```

- **Evidence Screenshot:** `screenshots/06-broken-release-symptom.png`

---

## 2. Investigation Trail
*List every check performed in chronological order and explicitly state what each check ruled **in** or ruled **out**.*

1. **Check 1 — `<command or inspection>`:**
   - *Observed:*
   - *Ruled in / Ruled out:*
2. **Check 2 — `<command or inspection>`:**
   - *Observed:*
   - *Ruled in / Ruled out:*
3. **Check 3 — `<command or inspection>`:**
   - *Observed:*
   - *Ruled in / Ruled out:*

---

## 3. Root Cause
*State the underlying technical root cause in **1–2 clear sentences** (distinct from the visible symptom).*

> *(To be completed after diagnosis)*

---

## 4. Fix & Before/After Proof
*Explain exactly what was changed (and/or how rollback restored service) and attach concrete before-and-after verification.*

### What Changed
- 

### Before (Broken State)
```text
# Paste failing output / status here
```

### After (Restored / Fixed State)
```text
# Paste healthy /api/health, /api/version, and docker ps output here
```

- **Evidence Screenshot:** `screenshots/07-rollback-execution-and-restored.png`

---

## 5. Design Reflection
*Write **one focused paragraph** answering: Did our Phase 0 design make this failure more or less likely to happen, or easier or harder to catch? What would we change about the **design** itself — not merely the immediate fix — to prevent or catch this earlier?*

> *(To be completed after fix verification)*
