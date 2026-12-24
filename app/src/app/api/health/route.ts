import { NextResponse } from 'next/server';
import pool from '@/lib/db';
export const dynamic = 'force-dynamic';

/** 200 only if the site can reach its database. Public: Docker and the deployment call it. */
export async function GET() {
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    console.error('Health check: database unreachable', error);
    return NextResponse.json({ status: 'error' }, { status: 503 });
  }
  return NextResponse.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: process.env.NEXT_PUBLIC_APP_VERSION || 'unknown',
  });
}
