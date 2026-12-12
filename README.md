# HexaWLED Studio

Set up Govee Glide Hexa **H6061** panels with standard WLED. Studio runs locally. After setup, choose effects in WLED and close Studio.

## Install

You need Python 3, a browser, and a working H6061 installation on an ESP32 with **WLED 16.0.1** and one forward WS281x output. Review the [hardware notes](docs/HARDWARE.md) before wiring the panels.

[Download and extract Studio](https://github.com/bytesize-zz/hexawled-studio/archive/refs/heads/main.zip), then run this from its folder:

```sh
python3 server.py
```

Open [Studio on this computer](http://127.0.0.1:8765).

1. **Controller.** Enter your WLED controller’s local IPv4 address and select **Connect and continue**.
2. **Layout.** Match the front-view orientation and first input edge to your wall. Add panels in cable order using the printed output numbers.
3. **Apply.** Studio saves a local backup, restarts WLED, and checks the new configuration.
4. **Done.** Open WLED and choose an effect.

## Help

- [Optional validation](docs/VALIDATION.md) shows how to identify a panel, check its colors, and recognize normal diffuser blending.
- [Troubleshooting](docs/TROUBLESHOOTING.md) covers missing light, wrong zones, seams, controller recovery, and experimental maps.
- [Contribute](CONTRIBUTING.md) or share a hardware observation in [GitHub Discussions](https://github.com/bytesize-zz/hexawled-studio/discussions), [GitHub Issues](https://github.com/bytesize-zz/hexawled-studio/issues), or the [original community discussion](https://www.reddit.com/r/WLED/comments/1ygy0ki/will_it_yes_it_will_govee_glide_hexa_wled/).
