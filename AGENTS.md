This is a Blood workspace (`workspace.blood`, one `package.blood` per folder in `pkg/`).
Read `docs/DESIGN.md` first: it says what each package is for and the shapes they share.
Run `blood guide` for syntax/laws, `blood guide std` for typed stdlib signatures, and `blood guide list` for all topics.
Write it the Blood way: anything outside the program (time, chance, disk, network, the browser) is a service in `needs`. Read `blood guide effects` and the section "Effects" of `docs/DESIGN.md`.
Prove what you can: first in a type (`where`, a sealed type, `linear`), then `requires`/`ensures`, then a `pkg/verify` check of every order of events. See "Proof" in `docs/DESIGN.md`.
Run `blood check` and `blood test` after edits (both auto-sync disk), and `blood lint` at the end.
