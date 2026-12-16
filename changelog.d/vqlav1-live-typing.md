none

- Live while typing (Ben's live-preview rule): LaserLab's part X, Y and angle and the bed's width, height and gap, ImageLab's DPI, mm per pixel and Brightness box, and TestLab's load amount, load angles and heat values now show their result at each pause in typing (120 ms, @fission/ui live-typing.ts), not only on Enter. LaserLab stores each box's typing as one undo step (merge key); TestLab draws a preview and stores on Enter only; a value that doesn't read is said and leaves the view as it was.
- TestLab T4: a load's arrow is as long as its force (0.2 of the part at 100 N, 0.075 longer each tenfold, 0.05 to 0.5; a pressure by its total over its faces), so a bigger load looks bigger.

public:
- In ImageLab, typed DPI, mm per pixel and Brightness now update the image as you type, before you press Enter.
