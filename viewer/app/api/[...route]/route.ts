let app: { fetch: (r: Request) => Response | Promise<Response> } | undefined

/** The live file API over projects/. Only the local site has it; the public build answers 404 and leaves the code out. */
async function handle(request: Request) {
  // Written out here, not imported, so the build can drop the rest.
  if (process.env.NEXT_PUBLIC_SHOWCASE === '1') return new Response('Not found', { status: 404 })
  app ??= (await import('~/server/app.ts')).createApp()
  return app.fetch(request)
}

export const dynamic = 'force-dynamic'
export { handle as GET, handle as HEAD, handle as POST }
