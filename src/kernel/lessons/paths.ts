// The Academy lesson on paths (#729): choosing the paths you work in, and reaching a screen outside them.
// Its own short track, listed last in lessons/index.ts.
import type { Lesson, Track } from '../academy';
import { did, question } from './steps';

export const PATH_LESSON: Lesson = {
  id: 'fd-path',
  title: 'Choose your path',
  why: 'The OS has many screens, and most jobs use a few of them. A path shows only the apps and tabs one job needs, such as Operations, Finance or Planning, and gives the job a home page with what needs you now. You can work in several paths and switch between them in one click; nothing is ever out of reach.',
  minutes: 3,
  steps: [
    {
      id: 'open-home',
      do: 'Open your path’s home.',
      hint: 'In the top bar, press “Path:” and choose “Manage my paths” at the bottom of the list. Or press g, then h.',
      show: { target: 'Choose a path' },
      check: (c) => c.ui.route === 'home',
      done: 'This is the home of the path you are on.',
    },
    {
      id: 'choose',
      do: 'Tick the paths you work in and save them.',
      hint: 'Under “Choose your paths”, tick one or more jobs and press “Save my paths”. With two or more, the top bar shows a button for each.',
      show: { route: 'home', target: 'Choose your paths' },
      check: (c) => did(c, 'PATHS_CHOSEN', (e) => Array.isArray(e.paths) && e.paths.length > 0),
      done: 'Saved. The bar on the left now shows only your path’s apps once this lesson closes.',
    },
    question(
      'reach',
      'A screen you need is not in your path. How do you get to it?',
      'Read the line under the path’s name on its home page.',
      'Search for it with Ctrl K, or switch to Everything',
      ['Ask an admin to add it', 'It cannot be reached from this path', 'Reload the page'],
    ),
    question(
      'menu',
      'Your team’s menu leaves out Radar. What does that change?',
      'Read the first lines under “Your team’s menu”, further down the same page.',
      'Only the bar: search still opens Radar, and you can add it to your own menu there',
      ['You no longer have permission to open Radar', 'Radar stops working for the team', 'Its warnings are deleted'],
    ),
  ],
  wrap: 'A path hides clutter, never screens: the search box, the g-key shortcuts and the Everything path reach every one. A team’s menu works the same way: an admin leaves out the apps the team does not use, and anyone can add one back for themselves. While a tour or lesson is open, every app shows so the steps can find what they point at.',
};

export const PATHS_TRACK: Track = {
  id: 'paths',
  title: 'Find your way',
  blurb: 'Paths: only the apps and tabs your job needs, a home with what needs you now, and every other screen still one search away.',
  badge: 'Pathfinder',
  lessons: [PATH_LESSON],
};
