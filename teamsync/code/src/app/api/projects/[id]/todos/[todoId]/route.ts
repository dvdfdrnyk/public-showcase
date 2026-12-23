import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Project from '@/models/Project';
import mongoose from 'mongoose';
import { NextResponse } from 'next/server';

// PATCH — mark complete (top-level or subtodo)
// Body: { completed: true, parentId?: string }
export const PATCH = withAuth(async (req, context, _user) => {
  const { id, todoId } = await context.params;
  const body = (await req.json().catch(() => null)) as { completed?: unknown; parentId?: unknown } | null;
  const completed = body?.completed;
  const parentId = typeof body?.parentId === 'string' ? body.parentId : undefined;

  if (typeof completed !== 'boolean') {
    return NextResponse.json({ error: 'completed is required' }, { status: 400 });
  }
  // These ids go into ObjectId casts: a malformed one is 404, not a 500.
  if (
    !mongoose.isObjectIdOrHexString(id) ||
    !mongoose.isObjectIdOrHexString(todoId) ||
    (parentId !== undefined && !mongoose.isObjectIdOrHexString(parentId))
  ) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  await connectDB();

  const now = completed ? new Date() : null;

  let project;

  if (parentId) {
    // Subtodo — use arrayFilters
    project = await Project.findByIdAndUpdate(
      id,
      {
        $set: {
          'todos.$[todo].subtodos.$[sub].completed': completed,
          'todos.$[todo].subtodos.$[sub].completed_at': now,
        },
      },
      {
        arrayFilters: [
          { 'todo._id': new mongoose.Types.ObjectId(parentId) },
          { 'sub._id': new mongoose.Types.ObjectId(todoId) },
        ],
        returnDocument: 'after',
      },
    ).lean();
  } else {
    // Top-level todo
    project = await Project.findOneAndUpdate(
      { _id: id, 'todos._id': new mongoose.Types.ObjectId(todoId) },
      {
        $set: {
          'todos.$.completed': completed,
          'todos.$.completed_at': now,
        },
      },
      { returnDocument: 'after' },
    ).lean();
  }

  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ todos: project.todos ?? [] });
});

// DELETE — remove a todo or subtodo
// Query: ?parentId=xxx for subtodo deletion
export const DELETE = withAuth(async (req, context, _user) => {
  const { id, todoId } = await context.params;

  const url = new URL(req.url);
  const parentId = url.searchParams.get('parentId');
  if (
    !mongoose.isObjectIdOrHexString(id) ||
    !mongoose.isObjectIdOrHexString(todoId) ||
    (parentId !== null && !mongoose.isObjectIdOrHexString(parentId))
  ) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  await connectDB();

  let project;

  if (parentId) {
    // Delete subtodo — use arrayFilters with $pull
    project = await Project.findByIdAndUpdate(
      id,
      {
        $pull: {
          'todos.$[todo].subtodos': { _id: new mongoose.Types.ObjectId(todoId) },
        },
      },
      {
        arrayFilters: [{ 'todo._id': new mongoose.Types.ObjectId(parentId) }],
        returnDocument: 'after',
      },
    ).lean();
  } else {
    // Delete top-level todo (and all its subtodos)
    project = await Project.findByIdAndUpdate(
      id,
      { $pull: { todos: { _id: new mongoose.Types.ObjectId(todoId) } } },
      { returnDocument: 'after' },
    ).lean();
  }

  if (!project) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ todos: project.todos ?? [] });
});
