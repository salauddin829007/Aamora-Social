# Aamora Social independent backup setup

This workflow mirrors the complete Git history, branches and tags from the source repository to a **separate private GitHub repository** after pushes and once daily.

## One-time setup (owner action required)

1. Create a new GitHub repository named `Aamora-Social-Backup` under your account and set **Visibility: Private**. Do not initialize it with a README, license or .gitignore.
2. In the backup repository, enable a ruleset/branch protection for its default branch where possible. Limit who can administer or delete this repository. Keep a second owner-controlled account with recovery access.
3. Create a fine-grained personal access token restricted to the source repository (Contents: Read) and backup repository (Contents: Read and write). Do not grant organization, account, workflow, or unrelated repository permissions.
4. In the source repository settings, add the token as Actions secret `AAMORA_BACKUP_TOKEN`.
5. Add Actions repository variable `AAMORA_BACKUP_REPO` with value `YOUR_GITHUB_USERNAME/Aamora-Social-Backup`.
6. Run **Actions → Aamora independent source backup → Run workflow**. Confirm the backup repository receives branches and history.

## Important limitations

- Until the private repository and both Actions settings are created, the workflow intentionally fails closed and **no independent backup exists yet**.
- This is a source-code backup, not a database/media backup. Supabase database exports and private R2 media need a separate encrypted backup plan.
- A source-repository administrator or compromised workflow could misuse a repository secret. Use a fine-grained token with only the two repositories above, protect the source branch with required reviews, and protect the backup repository independently.
- A mirror follows source refs, including deletions. Restrict access to the backup repository and keep periodic offline/encrypted exports for recovery from malicious deletion.
- Restoring requires an owner-approved operation. This workflow never deploys or changes production URLs.

Never put the token in source code, HTML, APK assets, Supabase public settings, or chat.
