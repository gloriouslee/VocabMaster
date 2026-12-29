// @vitest-environment jsdom
import { createElement as h } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NextStepCard } from '@/components/dashboard/NextStepCard';
import { ShareDialog } from '@/components/library/ShareDialog';
import { QuizConfig } from '@/components/quiz/QuizConfig';
import { DEFAULT_DAILY_PREFS, nextStep } from '@/lib/dailyPlan';
import type { Vocabulary } from '@/types';

vi.mock('@/lib/supabase', () => ({ supabase: null }));
vi.mock('next/image', () => ({ default: () => null }));
vi.mock('next/link', () => ({ default: 'a' }));
afterEach(cleanup);

const step = nextStep({
  prefs: DEFAULT_DAILY_PREFS, activity: { reviewsToday: 10, newToday: 10 }, dueNow: 0, newWords: 50,
});
const props = { step, reviewsToday: 10, dailyGoal: 20, examPhase: 'normal' as const };

it('distinguishes completed scheduled reviews from the personal target', () => {
  render(h(NextStepCard, props));
  expect(screen.getByRole('heading').textContent).toBe('Scheduled reviews complete');
  expect(screen.getByText(/personal goal is 10 of 20/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Study options' }).getAttribute('href')).toBe('/study');
});

it('offers to resume a saved practice session before starting another plan', () => {
  render(h(NextStepCard, { ...props, resume: { remaining: 3, practice: true } }));
  expect(screen.getByRole('heading').textContent).toBe('Resume practice');
  expect(screen.getByText(/3 cards left/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Resume' }).getAttribute('href')).toBe('/study');
});

it('defaults new collections to private and explains which content stays private', () => {
  render(h(ShareDialog, {
    folder: { id: 'one', name: 'Travel' }, wordCount: 6, existing: null, onClose: vi.fn(), onChanged: vi.fn(),
  }));
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /Private/ }).checked).toBe(true);
  expect(screen.getByText(/Personal notes and learning progress stay private/)).toBeTruthy();
  fireEvent.click(screen.getByRole('radio', { name: /Public/ }));
  expect(screen.getByRole('checkbox')).toBeTruthy();
});

it('lets the learner start a quick check without altering review dates', () => {
  const onStartQuiz = vi.fn();
  const vocabularies = Array.from({ length: 10 }, (_, i) => ({
    id: String(i), word: 'term' + i, meaning: 'meaning' + i, status: 'new',
  } as Vocabulary));
  render(h(QuizConfig, {
    folders: [], vocabularies, history: [], weaknessInfo: new Map(), resume: null,
    initialPrefs: { count: 10, source: 'random', format: 'typing', applyToSchedule: true },
    onResume: vi.fn(), onDiscardResume: vi.fn(), onStartQuiz,
  }));
  expect(screen.getByRole<HTMLInputElement>('radio', { name: /Scheduled review/ }).checked).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: /Quick check/ }));
  fireEvent.click(screen.getByRole('button', { name: /Start quick check/ }));
  expect(onStartQuiz).toHaveBeenCalledWith(expect.objectContaining({ applyToSchedule: false }));
});

it('shows only actionable counts and carries the selected duration into study', () => {
  const fresh = nextStep({
    prefs: DEFAULT_DAILY_PREFS, activity: { reviewsToday: 0, newToday: 0 }, dueNow: 0, newWords: 50,
  });
  render(h(NextStepCard, { ...props, reviewsToday: 0, step: fresh }));
  expect(screen.getByRole('heading').textContent).toBe('10 new words');
  fireEvent.click(screen.getByRole('button', { name: '3 min' }));
  expect(screen.getByRole('heading').textContent).toBe('4 new words');
  expect(screen.getByRole('link', { name: /Start/ }).getAttribute('href')).toBe('/study?start=1&minutes=3');
  expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('20');
});
