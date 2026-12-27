# Backing up surfaces and bringing them back

Pi Roam's own backup copies every surface to a folder while people work on them, and its own restore brings them back on an empty machine. Exosurface adds nothing to either. Written for Pi Roam 1.11.0; `plugins/roam-plugin-exosurface/demo/backup` runs these steps on two machines of its own.

## 1. Switch it on

Make a folder for the backup, on another drive than Pi Roam's own data. Then add this to `~/.config/pi/server/default/pi.json` (`pi-roam paths` says where that is on your machine), with your folder as `path`:

```json
"kinds": {
  "pi.backup.backup": {
    "value": {
      "enabled": true,
      "target": {
        "type": "folder",
        "settings": { "machine": { "thing": "pi.environments.this-device" }, "path": "/mnt/backup/pi" }
      }
    }
  }
}
```

A running Pi Roam reads the file at once; no restart is needed. The switch on its settings page still says "Coming soon", so the file is the way. Pi Roam never makes the folder: while it is not there, as with a drive not plugged in, nothing is copied until it is back.

While you are there, save the **Recovery key** that the Backup's settings now show, away from this machine and from the backup.

## 2. See that it has caught up

Open Pi's Settings, then Backup. It has caught up when **Backed up** stands under its name and every session is counted as Backed up. Until then the folder may lack some surfaces. People can go on typing: later words follow by themselves, usually within seconds.

If words are saved faster than Pi Roam writes the copy, without a break, it stays at **Uploading** and the count of sessions backed up stays at 0: a copy counts as done only once nothing new was saved while it was written. We saw this with a word every 5 milliseconds, and not with one every 20.

## 3. Bring it back

On the new machine, install Pi Roam and get this plugin ready, but do not start Pi Roam: a restore from a folder needs a Pi that was never started.

1. Write the new `pi.json` with the plugin's source, the `plugins/` folder of this repository ([how to build it](../plugins/roam-plugin-exosurface/README.md#how-pi-roam-gets-it)): `{ "plugins": { "sources": ["/path/to/this/repository/plugins"] } }`. If you had a `models.json`, put it beside it.
2. Run `pi-roam restore --from /mnt/backup/pi`.
3. When the command has ended, open the link it prints.

Every surface is there with its words, comments, kept lines and removed lines, and with what Exo changed. A press that was waiting for Exo goes to Exo now. If a surface says that something "is not served here", the plugin did not start along: run `pi-roam apply`. Nothing is lost.

The restored Pi still has the backup switched on, with the old folder's path. Give it a new, empty folder in its `pi.json`, as in step 1.

## What a backup does not hold

- **The vault's key.** Saved logins are in the backup, locked. `pi-roam restore` does not ask for the key, so after it you sign in to each provider again. To keep the logins, start the new Pi instead, choose **Restore a Pi** on its Home page, and type the recovery key there. The demo does not run that way.
- **Your configuration files**, such as `pi.json` and `models.json`, and the plugin itself. Keep copies of the files.
- **Words saved after the last copy**, when the machine is lost before they were copied.
