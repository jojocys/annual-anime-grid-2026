import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Visibility } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { VisibilityService } from '../../common/visibility.service';

export interface GridUpsertInput {
  position: number;
  template_key: string;
  custom_title?: string | null;
  visibility: Visibility;
  contribute_to_public: boolean;
  items: { ref_type: 'subject' | 'character'; ref_id: number; reason?: string | null; order: number }[];
}

@Injectable()
export class GridsService {
  constructor(private readonly prisma: PrismaService, private readonly vis: VisibilityService) {}

  async listMine(userId: string) {
    const grids = await this.prisma.showcaseGrid.findMany({
      where: { user_id: userId },
      orderBy: { position: 'asc' },
      include: { items: { orderBy: { order: 'asc' } } },
    });
    return this.enrichGrids(grids);
  }

  async listForUser(targetId: string, viewerId?: string) {
    const isOwner = viewerId === targetId;
    const isFriend = viewerId && !isOwner ? await this.vis.areFriends(targetId, viewerId) : false;
    const visibilityIn: Visibility[] = ['public'];
    if (isOwner) visibilityIn.push('friends', 'private');
    else if (isFriend) visibilityIn.push('friends');
    const grids = await this.prisma.showcaseGrid.findMany({
      where: { user_id: targetId, visibility: { in: visibilityIn } },
      orderBy: { position: 'asc' },
      include: { items: { orderBy: { order: 'asc' } } },
    });
    return this.enrichGrids(grids);
  }

  private async enrichGrids<T extends { items: { ref_type: string; ref_id: number }[] }>(grids: T[]): Promise<any[]> {
    const subjectIds = new Set<number>();
    const characterIds = new Set<number>();
    for (const g of grids) for (const it of g.items) {
      if (it.ref_type === 'subject') subjectIds.add(it.ref_id);
      else if (it.ref_type === 'character') characterIds.add(it.ref_id);
    }
    const [subjects, characters] = await Promise.all([
      subjectIds.size
        ? this.prisma.animeSubject.findMany({
            where: { id: { in: [...subjectIds] } },
            select: { id: true, name: true, name_cn: true, name_en: true, cover: true },
          })
        : Promise.resolve([] as any[]),
      characterIds.size
        ? this.prisma.character.findMany({
            where: { id: { in: [...characterIds] } },
            select: { id: true, name: true, name_cn: true, image: true },
          })
        : Promise.resolve([] as any[]),
    ]);
    const subjectMap = new Map(subjects.map((s) => [s.id, s]));
    const charMap = new Map(characters.map((c) => [c.id, c]));
    return grids.map((g: any) => ({
      ...g,
      items: g.items.map((it: any) => ({
        ...it,
        subject: it.ref_type === 'subject' ? subjectMap.get(it.ref_id) ?? null : null,
        character: it.ref_type === 'character' ? charMap.get(it.ref_id) ?? null : null,
      })),
    }));
  }

  async upsert(userId: string, input: GridUpsertInput) {
    if (input.position < 0 || input.position > 8) throw new ForbiddenException('invalid_position');
    if (input.items.length > 9) throw new ForbiddenException('too_many_items');
    if (input.items.some((i) => (i.reason ?? '').length > 100)) throw new ForbiddenException('reason_too_long');

    const existing = await this.prisma.showcaseGrid.findUnique({
      where: { user_id_position: { user_id: userId, position: input.position } },
    });

    if (existing) {
      return this.prisma.$transaction(async (tx) => {
        await tx.showcaseGridItem.deleteMany({ where: { grid_id: existing.id } });
        const grid = await tx.showcaseGrid.update({
          where: { id: existing.id },
          data: {
            template_key: input.template_key,
            custom_title: input.custom_title ?? null,
            visibility: input.visibility,
            contribute_to_public: input.contribute_to_public,
            items: { create: input.items },
          },
          include: { items: { orderBy: { order: 'asc' } } },
        });
        return grid;
      });
    }
    return this.prisma.showcaseGrid.create({
      data: {
        user_id: userId,
        position: input.position,
        template_key: input.template_key,
        custom_title: input.custom_title ?? null,
        visibility: input.visibility,
        contribute_to_public: input.contribute_to_public,
        items: { create: input.items },
      },
      include: { items: { orderBy: { order: 'asc' } } },
    });
  }

  async reorder(userId: string, mapping: { id: string; position: number }[]) {
    // Drag & drop position swap. Use a temp negative offset to avoid unique-conflict.
    return this.prisma.$transaction(async (tx) => {
      // Park currently affected rows on negative positions
      for (const m of mapping) {
        await tx.showcaseGrid.update({
          where: { id: m.id },
          data: { position: -100 - m.position },
        });
      }
      // Verify ownership and apply final positions
      for (const m of mapping) {
        const g = await tx.showcaseGrid.findUnique({ where: { id: m.id } });
        if (!g || g.user_id !== userId) throw new ForbiddenException();
        await tx.showcaseGrid.update({ where: { id: m.id }, data: { position: m.position } });
      }
      return tx.showcaseGrid.findMany({ where: { user_id: userId }, orderBy: { position: 'asc' }, include: { items: true } });
    });
  }

  async remove(userId: string, gridId: string) {
    const g = await this.prisma.showcaseGrid.findUnique({ where: { id: gridId } });
    if (!g || g.user_id !== userId) throw new NotFoundException();
    await this.prisma.showcaseGrid.delete({ where: { id: gridId } });
    return { ok: true };
  }
}
