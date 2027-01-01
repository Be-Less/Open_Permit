import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { paginated, toPrismaPage } from './paginated';
import { PaginationQueryDto, SortOrder } from './pagination-query.dto';

describe('pagination', () => {
  describe('PaginationQueryDto', () => {
    const parse = (query: Record<string, string>) => {
      const dto = plainToInstance(PaginationQueryDto, query);
      return { dto, errors: validateSync(dto) };
    };

    it('defaults to page 1, 20 items, newest first', () => {
      const { dto, errors } = parse({});

      expect(errors).toHaveLength(0);
      expect(dto).toMatchObject({
        page: 1,
        limit: 20,
        sortOrder: SortOrder.Desc,
      });
    });

    it('converts query-string numbers', () => {
      const { dto, errors } = parse({
        page: '3',
        limit: '50',
        sortOrder: 'asc',
      });

      expect(errors).toHaveLength(0);
      expect(dto).toMatchObject({
        page: 3,
        limit: 50,
        sortOrder: SortOrder.Asc,
      });
    });

    it.each([
      [{ page: '0' }, 'page'],
      [{ limit: '101' }, 'limit'],
      [{ limit: '2.5' }, 'limit'],
      [{ sortOrder: 'sideways' }, 'sortOrder'],
    ])('rejects %j', (query, property) => {
      const { errors } = parse(query);

      expect(errors.map((e) => e.property)).toContain(property);
    });
  });

  it('computes skip/take', () => {
    expect(toPrismaPage({ page: 1, limit: 20 })).toEqual({ skip: 0, take: 20 });
    expect(toPrismaPage({ page: 4, limit: 25 })).toEqual({
      skip: 75,
      take: 25,
    });
  });

  it('builds the response envelope', () => {
    expect(paginated(['a', 'b'], 41, { page: 2, limit: 20 })).toEqual({
      data: ['a', 'b'],
      meta: { page: 2, limit: 20, total: 41, totalPages: 3 },
    });
    expect(paginated([], 0, { page: 1, limit: 20 }).meta.totalPages).toBe(0);
  });
});
