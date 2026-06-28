import { NextResponse } from 'next/server';

import { retryFailedDelivery } from '@/lib/domain/deliveries';

interface RouteParams {
  params: Promise<{ id: string }>;
}

const ERROR_STATUS: Record<string, number> = {
  DELIVERY_NOT_FOUND: 404,
  DELIVERY_ALREADY_PUBLISHED: 409,
  DELIVERY_NOT_RETRYABLE: 400,
};

export async function POST(_request: Request, { params }: RouteParams) {
  const { id } = await params;

  try {
    const delivery = retryFailedDelivery(id);
    return NextResponse.json({ delivery }, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Retry failed';
    const status = ERROR_STATUS[message] ?? 500;
    return NextResponse.json({ error: message }, { status });
  }
}
