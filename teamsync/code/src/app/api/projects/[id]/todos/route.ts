import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { readTodoList } from '@/lib/todo-input';
import { NextResponse } from 'next/server';

// PUT — replace the entire todos array (batch save from client)
export const PUT = withAuth(async (req, context, _user) => {
  const { id } = await context.params;
  if (!mongoose.isObjectIdOrHexString(id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  await connectDB();

  const body = (await req.json().catch(() => null)) as { todos?: unknown } | null;
  // Rebuilt from the known fields only, with types and sizes checked (lib/todo-input.ts).
  const todos = readTodoList(body?.todos);
  if (!todos.ok) {
    return NextResponse.json({ error: todos.error }, { status: 400 });
  }

  // The schema's todo _id is a String, so the browser's UUIDs pass the
  // update validators the database applies to every update.
  const project = await Project.findByIdAndUpdate(
    id,
    { $set: { todos: todos.value } },
    { returnDocument: 'after' },
  ).lean();

  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ todos: project.todos ?? [] });
});
