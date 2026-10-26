# Contributing to Pear

Welcome to the Pear engineering team! This guide outlines our team development workflow, Git conventions, and safety rules so that all 4 team members can build in parallel without stepping on each other's toes or running into merge conflicts.

---

## 🌟 The 5 Golden Rules

1. **Never push directly to `main`:** All code enters `main` through a GitHub Pull Request (PR).
2. **The Data Contract is Frozen:** Do NOT change `src/types/trip.ts` without explicit agreement from all 4 teammates.
3. **Keep Branches Short-Lived:** Aim to merge your branch within 24–48 hours. Small, frequent merges prevent merge conflicts.
4. **Always Verify Locally Before Pushing:** Run `npm run build` locally. If there are red errors, fix them before opening a PR.
5. **The Green `main` Rule:** If `main` ever fails to build, all new feature development pauses until `main` is fixed.

---

## 🚀 Local Setup Quickstart

Get the project running locally in three commands:

```bash
# 1. Clone the repository
git clone https://github.com/elginator/pear.git
cd pear

# 2. Install dependencies
npm install

# 3. Start the local development server
npm run dev
```

Open your browser to `http://localhost:5173`.

---

## ⚡ Daily PR Workflow (TL;DR)

> **Pro Tip (Run Once Ever):** Run this command once in your terminal so you never have to type `-u origin <branch-name>` again. From then on, you can just type `git push`!
>
> ```bash
> git config --global push.autoSetupRemote true
> ```

Whenever you build a feature or fix a bug, just follow these 4 steps:

```bash
# 1. Start on a new branch
git checkout main
git pull
git checkout -b feat/my-feature

# 2. Do your work, verify, and push
npm run build
git add .
git commit -m "feat: short description of what you did"
git push

# 3. Merge on GitHub
# Go to github.com/elginator/pear -> Click "Compare & pull request"
# Wait for the green check (build passes) -> Click "Squash and merge"

# 4. Clean up your laptop (delete merged branch)
git checkout main
git pull
git branch -d feat/my-feature
```

---

## 🌿 Trunk-Based Feature Branch Workflow

We use **Trunk-Based Development**. Our single long-lived branch is `main` (the trunk). Every feature or bug fix is developed on a small, short-lived branch created off `main` and merged back via a Pull Request.

```
main (always working) ───●──────────●────────────●─────────●───
                          \        /            /         /
feat/setup-form            └──●───┘            /         /
                                     \        /         /
feat/synthesis-engine                 └──●───┘         /
                                                \     /
feat/timeline-cards                              └───┘
```

---

## 🛠️ Step-by-Step Workflow

### Step 1: Start Fresh from `main`

Before starting any new task, make sure your local `main` has the latest code merged by teammates:

```bash
git checkout main
git pull
```

### Step 2: Create a Short-Lived Feature Branch

Pick a descriptive branch name using one of our standardized prefixes:

```bash
# Syntax: git checkout -b <prefix>/<short-description>
git checkout -b feat/activity-card
```

#### Branch Naming Reference:

| Prefix  | Use For                             | Example                                         |
| :------ | :---------------------------------- | :---------------------------------------------- |
| `feat/` | New UI component or algorithm logic | `feat/trip-setup-form`, `feat/scheduler-engine` |
| `fix/`  | Bug fixes                           | `fix/meal-window-gap`, `fix/mobile-padding`     |
| `test/` | Adding mock fixtures or tests       | `test/nyc-mock-fixtures`                        |
| `docs/` | Updating project documentation      | `docs/update-readme`                            |

---

### Step 3: Work in Your Designated Directory

Stay within your assigned workstream files to avoid Git conflicts:

- **Menachem:** `src/components/onboarding/`, `src/lib/storage/`, `src/App.tsx`
- **Abduallah:** `src/engine/scheduler.ts`, `src/engine/haversine.ts`, `src/components/summary/`
- **Derek:** `src/components/timeline/`, `src/engine/recalculate.ts`
- **Angel:** `src/components/venues/`, `public/data/`, `src/lib/venueFilters.ts`

---

### Step 4: Verify Locally (The Pre-Push Check)

Run the build script in your terminal:

```bash
npm run build
```

- If it builds cleanly: you are ready to commit!
- If it displays TypeScript or syntax errors: fix them before committing.

---

### Step 5: Commit and Push

Make clear, atomic commits explaining what was added or fixed:

```bash
git status
git add .
git commit -m "feat(timeline): implement ActivityCard component with arrival badges"
git push
# Note: If you haven't enabled autoSetupRemote yet, use: git push -u origin feat/activity-card
```

---

### Step 6: Open and Merge Your Pull Request on GitHub

1. Navigate to our repository on GitHub: [github.com/elginator/pear](https://github.com/elginator/pear).
2. Click the green **Compare & pull request** button.
3. Verify your checklist items.
4. Wait for the automated **`build`** check to turn green (✅) — usually takes ~20 seconds.
5. Click **Squash and Merge** (no waiting on teammate review approvals required!).
6. Click **Delete branch** on GitHub.

---

### Step 7: Clean Up Locally

Switch back to `main` on your laptop, pull the merged code, and delete your local branch:

```bash
git checkout main
git pull
git branch -d feat/activity-card
```

---

## ❓ Frequently Asked Questions & Troubleshooting

### What if someone else merged while I was working on my branch?

Before pushing your branch, pull the latest changes from `main` into your feature branch:

```bash
git checkout main
git pull
git checkout feat/your-branch-name
git merge main
```

If there are merge conflicts, VS Code will highlight the conflicting lines. Choose the correct version, run `npm run build` to verify, commit the merge, and push.

### Can I change a type in `src/types/trip.ts`?

**Do not change it on your own.** If you discover a missing field or need a data change, message the group chat. Once all 4 members agree, one person updates `src/types/trip.ts`, merges it to `main`, and everyone pulls `main` before continuing.

### My branch has been open for 3 days and isn't done. What should I do?

Break it up! If half of your feature is working and compiles cleanly, merge that working half into `main` now. Then create a new branch for the remainder. Never let a branch sit unmerged for days.
