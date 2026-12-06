import { Body, Controller, Get, Header, Module, Param, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators';
import { CatalogModule } from '../catalog/catalog.module';
import { AnnualAnimeGridService } from './annual-anime-grid.service';

@ApiTags('annual-anime-grid')
@Public()
@SkipThrottle({ auth: true })
@Controller('annual-anime-grid')
class AnnualAnimeGridController {
  constructor(private readonly grids: AnnualAnimeGridService) {}

  @Get('anime/search')
  search(@Query() query: unknown) {
    return this.grids.search(query);
  }

  @Get('anime/catalog')
  @Header('Cache-Control', 'no-cache')
  catalog() {
    return this.grids.readCatalog();
  }

  @Get('anime/:id/cover')
  @Header('Cache-Control', 'public, max-age=86400')
  async cover(@Param('id') id: string) {
    const { contentType, buffer } = await this.grids.loadCover(id);
    return new StreamableFile(buffer, { type: contentType, length: buffer.length });
  }

  @Post('drafts')
  newDraft(@Body() body: unknown) {
    return this.grids.saveDraft(body);
  }

  @Put('drafts/:id')
  saveDraft(@Param('id') id: string, @Body() body: unknown) {
    return this.grids.saveDraft(body, id);
  }

  @Get('drafts/:id')
  @Header('Cache-Control', 'no-store')
  loadDraft(@Param('id') id: string) {
    return this.grids.loadDraft(id);
  }

  @Post('shares')
  createShare(@Body() body: unknown) {
    return this.grids.createShare(body);
  }

  @Get('shares/:id')
  loadShare(@Param('id') id: string) {
    return this.grids.loadShare(id);
  }
}

@Module({
  imports: [CatalogModule],
  controllers: [AnnualAnimeGridController],
  providers: [AnnualAnimeGridService],
})
export class AnnualAnimeGridModule {}
