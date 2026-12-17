# Gradebook

`/gradebook` is a teacher-only workspace with independent, persistent gradebooks. Verified teachers share gradebooks, matching Axiom's shared-roster model. Student `/grades` results, overall grades, assessments, access codes, and test/quiz records are unaffected.

## Workflow

The layout follows the Gradekeeper reference: students form rows, assignments form narrow columns with vertical date/title/category/points headers, and the class, student, and overall-grade columns stay fixed during horizontal scrolling. Use the native horizontal scrollbar, trackpad, or Earlier/Later buttons to move across assignments. A 56-pixel margin after the add-assignment column gives a little extra space at the right edge. The grid is taller than the browser viewport by default (125% of viewport height on desktop and 110% on phones), and its bottom-right corner can be dragged to resize it vertically in supporting browsers; adjust the Assignment header height slider from 160 to 480 pixels to show longer titles. Phone layouts retain the fixed identity/grade columns, support horizontal touch scrolling, and provide score inputs at least 44 pixels tall. Sort students by class then name (the default), name alone, or highest grade. Class labels use numeric ordering, so 6A precedes 10A. Subject/class filters select which students are shown.

1. Choose **1st Semester** or **2nd Semester**, then a subject/class in **Class gradebook**. Existing books open automatically; a class/semester without a saved book starts a blank draft. Set its title, categories, and grading method in Settings. Each class/semester has independent scores; legacy all-roster books remain selectable.
2. The current Axiom roster populates the gradebook automatically. Filter by subject and class. Manage students in the existing Teacher section; there is no separate gradebook student list. With no saved gradebooks, the grid opens immediately using the current roster.
3. Add assignments with a title, date, category, and points possible.
4. Enter scores directly in the grid. Student and overall-grade columns remain visible while scrolling. Left/right arrows move the highlight between assignments in the same student row; Enter or up/down arrows move between students; Tab moves across fields; Escape restores the cell's committed value.
5. Use **Undo/Redo**, Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, or Ctrl+Y to reverse gradebook edits. Pending text entry and dialog fields retain normal text undo. History is bounded to 100 edits, stays within the current book, and resets on switching/reloading. It is not retained after refreshing. Deleting an entire book cannot be undone.
6. Valid scores autosave when you leave a cell. Assignment and settings changes autosave after Apply changes; undo/redo also persist. Averages update as scores commit. The status shows Saving, Saved, or Save failed. Save now is a manual fallback; Retry save preserves the current edits after an error. Class/semester changes and navigation wait for pending saves. Reloading or closing the tab warns while work is unsaved.

Click an assignment header to edit or delete it. Deleting an assignment removes its gradebook scores after confirmation. Student identities come from the current roster on every gradebook load and save, preserving scores by student ID when names or classes change. New students appear automatically on the next load; deleted students are excluded. Gradebook saves cannot change roster identities. Reducing an assignment maximum below an existing score is rejected. Book deletion also requires confirmation. **Reload saved** discards local edits after confirmation and fetches the server copy. Search matches student names or class labels; sort by name or highest grade. Subject/class filters determine the class average; name search does not.

## Grading

- Blank: ungraded, excluded from earned and possible points.
- `0`: graded zero, included in possible points.
- `M`: missing, treated as zero.
- `X`: excused, excluded from earned and possible points. Existing saved excused values display as X; entering the older EX spelling still works.
- Numeric scores must be finite and between zero and the assignment maximum; extra credit is not supported.
- Total points: total earned divided by total possible points across included assignments.
- Weighted categories: points average within each category, multiplied by its weight. Categories without graded work and zero-weight categories are excluded; remaining weights are normalized. Configured weights must total 100%.
- No graded work produces no average. Class average is the arithmetic mean of existing student averages in the selected subject/class, regardless of name search.
- Percentages display one decimal place; letter cutoffs use that rounded value. A ≥ 90%, B ≥ 80%, C ≥ 70%, D below 70%. D is the lowest letter; no F, pluses, or minuses are used.

## Storage and release

For further changes, test locally first and obtain explicit user approval before production deployment. Do not push `main` or deploy production as part of routine editing.

Run `npm run dev` and open `http://localhost:5173/gradebook-preview` for an interactive local sample gradebook without signing in. It includes 20 synthetic students, three classes, 15 assignments, and separate first/second semester books. Use the sample navigation to review Teacher, Gradebook, Leaderboards, and Reports; sample roster edits carry into the other views. Its saves stay in memory in that tab, refresh resets the samples, and no gradebook requests go to Supabase. The preview route and fixture data are excluded from production builds. The normal `/gradebook` route uses the Supabase environment configured for the app.

Apply `202612160001_gradebooks.sql`, deploy the updated `axiom-api` function, then deploy the frontend. This release was deployed to the linked Axiom project on December 16, 2026: the gradebook migration and updated API are applied, and Vercel production deployment `dpl_6PbH6W5yu2VMjrnPrfBac6Ugjyt9` is Ready at `https://axiomlearn.io/gradebook`.

The December 17 release includes the denser grid, optional bilingual name fields, semester/class books, undo/redo, leaderboards, reports, student previews, opt-in sharing controls, and local sample workspace. The user approved the release after local review. The matching database migrations and API were deployed before the Git push that triggers Vercel production deployment.

Gradebooks live in a separate RLS-enabled `gradebooks` table with no relationships or triggers affecting existing classroom records. Browser roles have no direct table or save-function access. The Edge Function validates the teacher token and role for list, read, save, and delete. It validates and allowlists each saved document.

Each save atomically compares a revision and advances it. Concurrent or stale saves/deletes are rejected, preserving on-screen edits. Reload the saved copy to resolve a conflict. Creation uses a client UUID; retrying an uncertain creation cannot create duplicate books. There is no automatic merge or draft recovery after closing a tab.

A book supports up to 1,000 current roster students, 100 assignments, and 20 categories. Limits bound document size and grid rendering. This version includes no gradebook file import, attendance, seating, email, or synchronization to the existing student overall grade.

## Verification

`tests/gradebook.test.ts` covers grading math, empty/missing/excused/zero scores, letter thresholds, and document validation. The Edge Function suite covers teacher-only access, allowlisting, score bounds, stale saves, revision-aware deletion, and isolation from existing grade tables. Run `supabase/tests/gradebooks_test.sql` against a disposable/staging database after applying the migration to check database grants and compare-and-swap behavior.

## Leaderboards and reports

`/leaderboards` is available to verified teachers and valid signed-in student sessions, but only explicitly published classes appear. Publication defaults off. Teachers set a separate 1–100 student count per subject/class (the default count is 3 when enabled). Only saved gradebook results count; ungraded students are excluded. A class-specific semester book takes precedence over a legacy all-roster book. Equal averages are ordered by name, then stable student ID. The API returns only class labels, names, and ranks, never grades, percentages, tokens, or access codes.

`/reports` is teacher-only and is linked from the Teacher dashboard. Select a saved semester/class book and either an individual progress report or a class summary. Individual reports include dated assignments, scores/maxima, category points/weights/percentages, graded/missing counts, and the calculated semester result. Blank and excused work are excluded from totals. Print / Save PDF opens the browser print dialog; select Save as PDF or a printer. Browser/system print support determines the available destinations on phones. Printed reports exclude navigation, controls, and credentials. Unsaved gradebook edits do not appear until saved.

For other environments, apply `202612160002_gradebook_class_semesters.sql` and deploy the matching API before the frontend. This migration creates a unique class/semester index for new scoped books without modifying legacy all-roster books. It was applied to the linked Axiom project on December 17, 2026.

## Opt-in sharing and student previews

The Teacher dashboard's **Advanced settings → Student sharing** panel has two switches per subject/class, both off when no saved settings exist: **Student progress reports** and **Publish class leaderboard**. Select a leaderboard count (1–100) and choose **Save sharing** for that class. Updates compare a revision so stale teacher tabs cannot overwrite newer settings. Reload sharing settings to resolve a conflict. Disabled classes are omitted entirely from Leaderboards. Published class boards are visible to all signed-in students and teachers; report permission applies only to students currently in that subject/class.

The student Grades page automatically offers its owner's shared reports when enabled. The server resolves identity from the student's opaque session token, selects the saved semester book, and removes every other student's identity and score row. Students cannot select another student or generate a class summary. Sharing off returns no report documents; reloading the student view observes a permission change. Student navigation only offers Leaderboards when an active class is published.

Use **Preview student view** on a Teacher roster row to view the same student content and sharing restrictions without changing the teacher's authentication session. Access codes remain masked in the roster and are available through Copy Code; use a private browser window to test Student Sign In itself. The local sample workspace also has a **Student view** tab, an identity selector, and the same opt-in sharing behavior, all backed by in-memory sample data.

The `202612160003_class_sharing.sql` migration adds RLS-protected class settings with both flags off by default and revision-checked service-role saves. It was tested in isolated PostgreSQL and applied to the linked Axiom project on December 17, 2026, before deploying the updated API. Apply it before the matching API/frontend when releasing to other environments.

The current local changes enable autosave with a serialized, revision-aware queue that coalesces waiting snapshots per book. Slow responses cannot replace newer local edits. Invalid scores stay highlighted and are not saved. Failed saves retain the latest snapshot for retry; a confirmed Reload saved discards that failed snapshot. Conflicts do not overwrite newer server data. The displayed name is Leaderboards throughout, sharing is collapsed behind Advanced settings, and the roster is wider/taller and resizable. The user approved production deployment of these follow-up changes on December 17, 2026. This frontend release uses the existing revision-checked API and requires no further database migrations or API deployment.
