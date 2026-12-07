export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.WORKBENCH_MODE !== 'supabase') {
    const { sweepDeadlines } = await import('./lib/exams');
    setInterval(() => {
      void sweepDeadlines().catch(error => console.error('Attempt deadline sweep failed', error));
    }, 5000).unref();
  }
}
