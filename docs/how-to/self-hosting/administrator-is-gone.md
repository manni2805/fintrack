# The administrator is gone

A FinTrack has exactly one administrator ([ADR 0030](../../adr/0030-instance-administration.md)): at first the person who did the setup.

Run the commands in the directory of your `compose.yaml`.

## The update stops because nobody is the administrator

Versions before the first release kept the role as a mark on the user. If somebody removed that mark in the database, the update cannot know who runs FinTrack, so the `migrate` service stops with `No user is the administrator of this FinTrack` and changes nothing.

1. Set the mark for the person who runs this FinTrack:

   ```sh
   docker compose exec postgres psql --username fintrack --command \
     "UPDATE app_user SET is_instance_admin = true WHERE email = 'lena@example.org'"
   ```

   It must answer `UPDATE 1`. With `UPDATE 0` no account has this address.

2. Start the update again: `docker compose up -d`.

If no account exists at all any more, [restore a backup](backup-and-restore.md).
