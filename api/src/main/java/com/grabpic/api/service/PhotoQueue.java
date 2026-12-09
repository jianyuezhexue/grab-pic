package com.grabpic.api.service;

import java.util.List;

public interface PhotoQueue {
    record PhotoMessage(String photoId, String storageUrl) {}

    void sendPhotoForProcessing(String photoId, String storageUrl);
    void sendPhotosForProcessingBatch(List<PhotoMessage> photos);
}
