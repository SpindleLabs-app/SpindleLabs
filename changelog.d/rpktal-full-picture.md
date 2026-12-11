none

- README leads with the kernel's range and its measured reliability (30,000 random booleans, no wrong solids; nightly checks against OpenCascade) and lists everything that works, everything in preview (Combine, Pattern, Shell, Chamfer, construction geometry, TestLab, LaserLab, the beta MCP server) and what is not built. llms.txt and the guide match. The preview list is one shared list (public-claims.mjs PREVIEW_SWITCHES), each entry checked to still be behind its switch; README and llms.txt checks fail when a preview is missing, called not built, or the numbers leave the top, each with deliberate breaks.

public:
- The home page, the guide and the summary for AI tools now list every tool that works or is in preview (marked as preview), and how reliable the geometry engine measures.
