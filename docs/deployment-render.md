# Deploying to Render

> The full guide — database, web service, environment, first deploy, CI wiring — is
> [#48](https://github.com/jessiicamaru/task-management/issues/48). This page starts with the part
> the entrypoint (#40) makes necessary.

## Rollback when a migration succeeded and the new code is broken

Migrations run in the container entrypoint before the server starts (`docs/docker.md`). If they
fail, the deploy fails and the previous instance keeps serving — nothing to do.

If they **succeed** and the new code then misbehaves, redeploy the previous image (Render →
the service → *Deploys* → previous deploy → *Rollback*). The migration stays applied: rolling back
the code does not roll back the schema. That only works because migrations **expand before they
contract** (`server/README.md`): the previous code must still run against the new schema. Do not run
`migrate:down` against production to "undo" a deploy — it drops columns the rollback may still need
and destroys their data.
