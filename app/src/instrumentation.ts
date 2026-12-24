/** Called once by Next.js when the server starts, before the first request. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { encryptExistingOrExit } = await import('./lib/encrypt-existing');
    await encryptExistingOrExit();
  }
}
