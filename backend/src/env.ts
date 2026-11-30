// Loads backend/.env into process.env when it exists (Node's built-in loader).
// Variables already set in the environment take precedence.
try {
  process.loadEnvFile();
} catch {
  // No .env file: rely on the real environment.
}
