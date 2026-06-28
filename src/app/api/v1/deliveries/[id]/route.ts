import { NextResponse } from 'next/server';

import { requireAgentApiKey } from '@/lib/api/agent-auth';
import { formatDeliveryDetail } from '@/lib/domain/agent-content';
import { getContentItemById } from '@/lib/domain/content-items';
import { getDeliveryById } from '@/lib/domain/deliveries';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: RouteParams) {
  const authError = requireAgentApiKey(request);
  if (authError) {
    return authError;
  }

  const { id } = await params;
  const delivery = getDeliveryById(id);
  if (!delivery) {
    return NextResponse.json({ error: 'Delivery not found' }, { status: 404 });
  }

  const contentItem = getContentItemById(delivery.content_item_id);
  if (!contentItem) {
    return NextResponse.json({ error: 'Content item not found' }, { status: 404 });
  }

  return NextResponse.json(formatDeliveryDetail(delivery, contentItem.project_id));
}
