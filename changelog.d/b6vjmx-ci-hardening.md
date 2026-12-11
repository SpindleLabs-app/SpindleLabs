fix

- CI hardening: AI eval runs Ollama from its official image pinned by digest, and a check refuses tagged images and downloads piped into a shell in any workflow; kernel random testing's background watcher holds no kernel key.

public: none
