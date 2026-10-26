import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_METADATA = 'anreise:isPublic';

/** Marks a route as reachable without login (dashboards, /login itself, static assets). */
export const Public = () => SetMetadata(IS_PUBLIC_METADATA, true);
