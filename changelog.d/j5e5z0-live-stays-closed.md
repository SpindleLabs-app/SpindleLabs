fix

- Live design: closing a live connection while it is reconnecting after a drop now really closes it (it used to open again and keep running), which also stops the live unit tests hanging CI.

public: none
