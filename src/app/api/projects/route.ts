import { NextResponse } from 'next/server';

import { createProject, listProjects } from '@/lib/domain/projects';

export async function GET() {
  const projects = listProjects();
  return NextResponse.json({ projects });
}

export async function POST(request: Request) {
  const body = (await request.json()) as { name?: string };
  if (!body.name?.trim()) {
    return NextResponse.json({ error: 'name is required' }, { status: 400 });
  }
  const project = createProject(body.name.trim());
  return NextResponse.json({ project }, { status: 201 });
}
