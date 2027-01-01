import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const pages = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/pages' }),
  schema: z.object({
    title: z.string(),
    // The name of the page in search results, link previews and the tab. The title without it.
    searchTitle: z.string().optional(),
    description: z.string(),
    updated: z.coerce.date().optional(),
  }),
});

const home = defineCollection({
  loader: glob({ pattern: 'home.md', base: './src/content' }),
  schema: z.object({
    title: z.string(),
    // The name of the page in search results, link previews and the tab. The title without it.
    searchTitle: z.string().optional(),
    description: z.string(),
    heading: z.string(),
    lead: z.string(),
    action: z.string(),
    features: z.array(z.object({ title: z.string(), text: z.string() })),
  }),
});

const instruments = defineCollection({
  loader: glob({ pattern: 'instruments.md', base: './src/content' }),
  schema: z.object({
    title: z.string(),
    // The name of the page in search results, link previews and the tab. The title without it.
    searchTitle: z.string().optional(),
    description: z.string(),
    lead: z.string(),
    categories: z.array(
      z.object({
        anchor: z.string(),
        title: z.string(),
        text: z.string(),
        instruments: z.array(
          z.object({
            // The ID of the sound in the studio
            id: z.string(),
            // The anchor and the name of the picture, where they are not the ID
            slug: z.string().optional(),
            name: z.string(),
            text: z.string(),
            programs: z.number().optional(),
            tags: z.array(z.string()).default([]),
            // Files of src/assets/samples, and what their buttons say
            samples: z.array(z.object({ file: z.string(), name: z.string() })).default([]),
            // An instrument without a panel has no picture.
            alt: z.string().optional(),
          }),
        ),
      }),
    ),
  }),
});

export const collections = { home, instruments, pages };
