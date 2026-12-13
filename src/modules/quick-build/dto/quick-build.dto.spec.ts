import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QuickBuildDto } from './quick-build.dto';

async function check(body: unknown) {
  const dto = plainToInstance(QuickBuildDto, body);
  return { dto, errors: await validate(dto) };
}

describe('QuickBuildDto text limits', () => {
  it('shortens a long "something not listed" name instead of failing', async () => {
    const long =
      'We offer overnight horse boarding with stalls and paddocks plus guest rooms in our farmhouse near the trails';
    const { dto, errors } = await check({
      items: [
        {
          kind: 'other',
          otherFor: 'horses',
          otherName: long,
          title: long + long,
          notes: 'x'.repeat(2500),
          price: 37.499,
        },
      ],
    });
    expect(errors).toHaveLength(0);
    expect(dto.items[0].otherName).toHaveLength(80);
    expect(dto.items[0].title).toHaveLength(120);
    expect(dto.items[0].notes).toHaveLength(2000);
    expect(dto.items[0].price).toBe(37.5);
  });

  it('accepts http photo links by upgrading them to https', async () => {
    const { dto, errors } = await check({
      items: [
        {
          kind: 'stalls',
          price: 35,
          photos: [
            'http://res.cloudinary.com/dgtnwn1lb/image/upload/v1/ridejoy/forms/a.jpg',
          ],
        },
      ],
    });
    expect(errors).toHaveLength(0);
    expect(dto.items[0].photos?.[0]).toBe(
      'https://res.cloudinary.com/dgtnwn1lb/image/upload/v1/ridejoy/forms/a.jpg',
    );
  });

  it('still rejects a missing price', async () => {
    const { errors } = await check({ items: [{ kind: 'stalls', price: 0 }] });
    expect(errors.length).toBeGreaterThan(0);
  });
});
