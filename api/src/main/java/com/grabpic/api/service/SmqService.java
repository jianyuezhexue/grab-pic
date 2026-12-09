package com.grabpic.api.service;

import com.aliyun.mns.client.CloudAccount;
import com.aliyun.mns.client.CloudQueue;
import com.aliyun.mns.client.MNSClient;
import com.aliyun.mns.model.Message;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

@Service
@ConditionalOnProperty(name = "photo.queue.provider", havingValue = "smq", matchIfMissing = true)
public class SmqService implements PhotoQueue {
    private static final int BATCH_SIZE = 16;
    private final MNSClient client;
    private final CloudQueue queue;
    private final ObjectMapper mapper;

    public SmqService(@Value("${SMQ_ENDPOINT}") String endpoint,
                      @Value("${SMQ_QUEUE_NAME}") String queueName,
                      @Value("${SMQ_ACCESS_KEY_ID}") String accessKeyId,
                      @Value("${SMQ_ACCESS_KEY_SECRET}") String accessKeySecret,
                      ObjectMapper mapper) {
        client = new CloudAccount(accessKeyId, accessKeySecret, endpoint).getMNSClient();
        queue = client.getQueueRef(queueName);
        this.mapper = mapper;
    }

    public void sendPhotoForProcessing(String photoId, String storageUrl) {
        queue.putMessage(toMessage(new PhotoMessage(photoId, storageUrl)));
    }

    public void sendPhotosForProcessingBatch(List<PhotoMessage> photos) {
        if (photos == null) return;
        for (int i = 0; i < photos.size(); i += BATCH_SIZE) {
            var batch = photos.subList(i, Math.min(i + BATCH_SIZE, photos.size()))
                    .stream().map(this::toMessage).toList();
            var results = queue.batchPutMessage(batch);
            if (results.size() != batch.size() || results.stream().anyMatch(Message::isErrorMessage)) {
                throw new IllegalStateException("SMQ did not accept all photo jobs");
            }
        }
    }

    private Message toMessage(PhotoMessage photo) {
        var message = new Message();
        message.setMessageBody(mapper.writeValueAsBytes(photo));
        return message;
    }

    @PreDestroy
    public void close() {
        client.close();
    }

}
