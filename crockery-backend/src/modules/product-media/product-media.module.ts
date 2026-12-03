import { Module } from '@nestjs/common';
import { ProductMediaService } from './product-media.service';
import { ProductMediaController } from './product-media.controller';
import { ProductImageUploadController } from './product-image-upload.controller';
import { ProductMediaStorage } from './product-media-storage.service';

@Module({
  controllers: [ProductMediaController, ProductImageUploadController],
  providers: [ProductMediaService, ProductMediaStorage],
  exports: [ProductMediaService],
})
export class ProductMediaModule {}
