---
name: i
description: Keep the i files of this project up to date with its code. Use when the person says "update i", "sync i", "record this in i", or after you changed a behaviour of a project that has an i/ folder.
---

# Keep i up to date

This project keeps the intent of its code in i, in the `i/` folder.

1. Run `{{i}} status`. It lists the code no `.i` file covers, the commits and unsaved changes that i has not recorded, and the `code` lines that point at code that no longer exists.
2. Read `i/_spec/language.md`, `i/_spec/states.md` and `i/_spec/organisation.md`.
3. Follow `i/compiler/03-record/CONTEXT.md`, in its sync case, for what `status` listed. When the person names a folder or a feature, cover that alone.
4. Run `{{i}} check` and fix every problem it reports.

To have the work done in a separate, visible session with any harness and model, the person can run `{{i}} sync` in a terminal. Commits need neither: the background recorder records them after each commit.
