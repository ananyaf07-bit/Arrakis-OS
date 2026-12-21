# Day 1 Foundation

The API returns a 40 × 40 terrain array, movement costs, and 3 settlements, 5 spice fields, and 4 water stations. Entities use distinct coordinates on non-rock cells.

Terrain clusters use seeded low-resolution NumPy random fields expanded to 40 × 40 and repeatedly averaged with adjacent cells. Thresholds classify the smooth fields as dunes and rocks; remaining cells are sand.

The frontend fetches the API at page load and draws terrain and labeled entity markers to an HTML Canvas. A terrain and marker legend, loading state, and backend error message are included.
