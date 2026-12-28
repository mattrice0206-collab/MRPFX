# MRPFX

Basketball broadcast graphics with NDI output. Windows.

## Install
Download `MRPFX-Setup-x.y.z.exe` from the latest release and run it. MRPFX checks for a newer
release when it starts and asks before downloading or installing. You can also press
**Check for updates**.

## Release a new version
1. Push your changes.
2. On GitHub: Releases, Draft a new release, create a tag such as `v0.12.0`, then Publish.
3. Wait for the "Build installer" run on the Actions tab. It attaches the installer and `latest.yml`.

The tag sets the version number. It has to be higher than the last release for apps to offer it.

## Run from source
Needs Windows, Node 24 and Visual Studio 2022 C++ build tools.

    npm ci
    npm start
