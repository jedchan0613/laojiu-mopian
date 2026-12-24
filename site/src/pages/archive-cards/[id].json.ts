import type { APIRoute } from 'astro';
import { archiveCardsById } from '../../data/archive-cards-index';

export function getStaticPaths() {
	return [...archiveCardsById.values()].map((entry) => ({
		params: {
			id: entry.id,
		},
	}));
}

export const GET: APIRoute = ({ params }) => {
	const entry = params.id ? archiveCardsById.get(params.id) : undefined;
	if (!entry) {
		return new Response('Not found', { status: 404 });
	}
	return new Response(entry.json, {
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Cache-Control': 'public, max-age=31536000, immutable',
		},
	});
};
