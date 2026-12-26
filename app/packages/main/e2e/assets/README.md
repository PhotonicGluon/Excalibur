# E2E Assets

`sample-video.webm` was made by

```bash
ffmpeg -hide_banner -y -f lavfi -i "testsrc=size=640x480:rate=15:duration=10" -f lavfi -i "sine=frequency=440:duration=10" -deadline realtime sample-video.webm
```

`sample-audio.ogg` was made by

```bash
ffmpeg -hide_banner -y -f lavfi -i "sine=frequency=440:duration=10" -c:a libopus sample-audio.ogg
```
