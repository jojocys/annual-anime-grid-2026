import { Body, Controller, Module, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsIn, IsString } from 'class-validator';
import { S3Service } from '../../common/s3.service';
import { CurrentUser, type AuthUser } from '../../common/decorators';

class PresignDto {
  @IsString() filename!: string;
  @IsIn(['image/png', 'image/jpeg', 'image/webp', 'image/gif']) contentType!: string;
}

@ApiTags('uploads')
@Controller('uploads')
class UploadsController {
  constructor(private readonly s3: S3Service) {}

  @Post('avatar/presign')
  presignAvatar(@CurrentUser() u: AuthUser, @Body() dto: PresignDto) {
    return this.s3.presignUpload(`avatars/${u.id}`, dto.contentType);
  }

  @Post('grid-poster/presign')
  presignPoster(@CurrentUser() u: AuthUser, @Body() dto: PresignDto) {
    return this.s3.presignUpload(`grid-posters/${u.id}`, dto.contentType);
  }
}

@Module({ controllers: [UploadsController] })
export class UploadsModule {}
