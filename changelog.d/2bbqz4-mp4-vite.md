fix

- The video reader refuses a file whose sample tables claim more samples than the file can hold before making room for them (a crafted 612-byte file made about 600 MB of arrays before it was refused).
- Vite moved to 8.4.4 for its development server security advisory.

public: none
