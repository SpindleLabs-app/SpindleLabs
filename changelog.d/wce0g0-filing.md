fix

- Kernel random testing and fuzzing file their issues in kernel-results again: the collect jobs ran their scripts through `kernel_ci.sh run`, which strips every token, so nothing had been filed since 13 Nov. New `kernel_ci.sh quiet` lets only GH_TOKEN and CODE_TOKEN through (output still only in the private log), checked so it only ever starts the two collect scripts; failure pictures' browser gets no token.

public: none
