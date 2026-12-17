none

- VideoLab F1c1: the MP4/MOV reader (not visible yet): reads box headers and only the movie box, never the media, and gives every sample's exact decode and presentation time in the track's ticks, its byte range and whether it is a keyframe, from the sample tables (stts, ctts incl. negative offsets, stss, stsz and stz2, stco and co64, stsc), the edit list (gaps, then one media edit, compared exactly), the display rotation and each track's size or channels and rate. Agrees with FFmpeg on every packet and frame of every MP4 test file (now with byte offsets in FFmpeg's reading), a hand-built 3-sample file and 300 seeded files against a simple model; anything it can't read exactly is refused with its own error code, one test break each, and 4,000 seeded broken files never throw anything else. Codec settings, colour and fragmented MP4 follow in F1c2.

public: none
